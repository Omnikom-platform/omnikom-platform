// Usage: node test-position.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of lib-position.mjs: the three rules (site-none, profile-none, not-local), applies(part, position, switches) and plan(position, switches, manifest, parts)
// that gives every engine part and every step ON or OFF with its rule (or the manager's reason) BEFORE a step runs. Invented businesses only; no network, no browser.
// engine-parts.json is the one list of the 20 parts, their steps and the rule that turns each off.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL, fileURLToPath } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, testTmp } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const SKILL = path.resolve(here, "..");   // the real tree: schemas/engine-parts.json and pipeline.json are read from here, never from a mutant copy
const PARTS_REAL = JSON.parse(fs.readFileSync(path.join(SKILL, "schemas", "engine-parts.json"), "utf8"));
const PIPELINE = JSON.parse(fs.readFileSync(path.join(SKILL, "pipeline.json"), "utf8"));

const IDS = ["demand", "trends", "serp", "bing", "maps", "competitors", "reviews", "ai", "ads", "index", "social", "speed", "authority", "site-phrases", "site-checks", "search-console", "listing", "anchors", "directories", "forums"];
const OFF_WHEN = {
  "site-none": ["site-checks", "speed", "search-console", "index", "site-phrases", "anchors"],
  "profile-none": ["listing"],
  "not-local": ["maps", "directories"],
};
// the steps that serve no part: they always run
const ENGINE_STEPS = ["doctor", "intake", "classify", "approve-business", "seeds", "approve-seeds", "research-plan", "approve-cost", "targets-validate", "client-profile", "analysis-judge", "report-live", "verify", "verify-ai", "client-copy", "client-copy-pdf", "page-plan", "approve-targets", "approve-plan", "confirm-profile", "audit-writer", "business-read", "phrase-worth", "actions", "web-read", "web-rivals"];

// the words of the beta key per part (owner 2026-12-06 for forums; 2026-12-08 for maps): betaWhy on the part row of engine-parts.json, word for word
const BETA_WHY = {
  forums: "Reddit is not in the beta (owner 2026-12-06); it comes back when the beta key is removed from engine-parts.json and REDDIT_TOKEN is set",
  maps: "Maps is not in the beta (owner: it opens later, by a measurement); it comes back when the beta key is removed from engine-parts.json",
  barred: "Not read by a program for now: Google, maps, assistants and directories are read by a person or not at all (HEAD, 23 December 2026).",   // CHAIN-1: the 14 readers a program does not run for now (betaSteps in every part that holds them)
  sitting: "The hand sitting for AI answers is not in the beta; the AI answers come from the two engineered prompts (owner 2026-12-06 12:09).",   // the hand sitting for AI answers (owner 2026-12-06 12:09; HEAD 2026-12-08 11:38): betaSteps on part ai, for ai-count and ai-import only
};
const place = (id, city, state, profile, kind = "branch") => ({ id, kind, city, state, address: kind === "branch" ? "1 Test Way" : null, profile });
const URL1 = "https://maps.test/place-1", URL2 = "https://maps.test/place-2";
const FIX = {
  // Two-State Realty Test: has a site, a profile on each of 2 places in 2 states, local
  full: { industry: "real-estate", site: "https://two-state-realty.test/", reach: "local", states: ["CA", "NV"], cities: ["Fakeville", "Mockton"], places: [place("p1", "Fakeville", "CA", URL1), place("p2", "Mockton", "NV", URL2)] },
  // No-Site Plumbing Test: no site, one place with a profile, local
  noSite: { industry: "plumbing", site: "none", reach: "local", states: ["CA"], cities: ["Fakeville"], places: [place("p1", "Fakeville", "CA", URL1)] },
  // Profile-None Bakery Test: site, local, the one place has no profile
  noProfile: { industry: "bakery", site: "https://profile-none-bakery.test/", reach: "local", states: ["CA"], cities: ["Fakeville"], places: [place("p1", "Fakeville", "CA", "none")] },
  // Wide Consulting Test: site, several states, a place served that has a profile, not local
  notLocal: { industry: "consulting", site: "https://wide-consulting.test/", reach: "several-states", states: ["CA", "NV"], cities: [], places: [place("p1", "Fakeville", "CA", URL1, "served")] },
  // Country Software Test: not local, with one branch office that holds a profile
  notLocalOffice: { industry: "software", site: "https://country-software.test/", reach: "country", states: [], cities: [], places: [place("p1", "Fakeville", "CA", URL1)] },
  // Unknown Profile Cafe Test: the profile was never asked
  unknownProfile: { industry: "cafe", site: "https://unknown-profile-cafe.test/", reach: "local", states: ["CA"], cities: ["Fakeville"], places: [place("p1", "Fakeville", "CA", "unknown")] },
  // a position that holds only the site (an old run folder whose run-key says site none): profile and reach unknown
  siteOnly: { site: "none" },
  // online only, no place at all
  online: { industry: "software", site: "https://online-only.test/", reach: "online", places: [] },
};
// MAPS-PLACE: a business with a branch (a place customers can visit) is local for maps and directories, whatever its reach
const BR = {
  oneStateBranch: { industry: "real-estate", site: "https://test-branch-realty.test/", reach: "one-state", states: ["CA"], cities: [], places: [{ ...place("p1", "Testville", "CA", URL1), address: "1 Test St" }, place("p2", "Mockton", "CA", "none", "served"), place("p3", "Fakeville", "CA", "none", "served")] },
  oneStateServed: { industry: "real-estate", site: "https://test-branch-realty.test/", reach: "one-state", states: ["CA"], cities: [], places: [place("p2", "Mockton", "CA", URL1, "served"), place("p3", "Fakeville", "CA", "none", "served")] },
  onlineBranch: { industry: "software", site: "https://online-branch.test/", reach: "online", states: [], cities: [], places: [place("p1", "Testville", "CA", URL1)] },
};
const step = (id, skipWhen) => (skipWhen ? { id, skipWhen } : { id });
const MANIFEST = { steps: [
  step("intake"), step("snapshot", ["site-none"]), step("psi", ["site-none"]), step("crux", ["site-none"]), step("checker", ["site-none"]),
  step("search-console", ["site-none"]), step("index-import", ["site-none"]), step("authority-anchors", ["site-none"]),
  step("city-centres", ["not-local"]), step("local-grid-plan", ["not-local"]), step("local-grid-import", ["not-local"]), step("capture-directories", ["not-local"]),
  step("capture-maps"), step("local"), step("capture-collect"), step("collect-reviews"),
] };
const BARRED = ["vantage", "google-crawl", "capture-collect", "collect-demand", "collect-serp", "collect-trends", "collect-social", "collect-ads", "collect-index", "ai-ask", "capture-maps", "collect-maps", "capture-directories", "collect-reviews"];
const SITE_STEPS = ["snapshot", "psi", "crux", "checker", "search-console", "index-import", "authority-anchors"];
const LOCAL_STEPS = ["city-centres", "local-grid-plan", "local-grid-import", "capture-directories"];

const off = (rows) => rows.filter((r) => r.mode === "OFF" && r.rule !== "beta").map((r) => r.id).sort();   // the beta key (C1) is tested by its own C1: lines; these lists are the position rules'
const row = (rows, id) => rows.find((r) => r.id === id) ?? { id, mode: "MISSING", reason: "", halves: [] };
const J = (v) => JSON.stringify(v);
const RULES_ALL = ["site-none", "profile-none", "not-local"];
const sw = (part, mode, reason = "the manager said so") => ({ part, mode, reason, by_staff: "11111111-1111-4111-8111-111111111111", at: "2026-12-04T10:00:00Z" });

async function scenarios(dir, fault) {
  const PARTS = fault?.parts ? fault.parts(structuredClone(PARTS_REAL)) : PARTS_REAL;   // a mutant changes the parts list only; the code under test is the real one
  const results = [], check = checker(results);
  const L = await import(pathToFileURL(path.join(dir, "lib-position.mjs")).href + "?t=" + Math.random());
  const plan = (pos, switches = [], manifest = MANIFEST) => L.plan(pos, switches, manifest, PARTS);
  const eq = (name, got, want) => check(name, J(got) === J(want), "got " + J(got) + " want " + J(want));
  const throws = (fn) => { try { fn(); return null; } catch (e) { return e; } };

  // --- engine-parts.json: the one list
  eq("parts: exactly the 20 ids, in order", PARTS.map((p) => p.id), IDS);
  check("parts: each has a label, a steps list and an offWhen list; the steps list is empty only for site-phrases", PARTS.every((p) => typeof p.label === "string" && p.label.length > 2 && Array.isArray(p.steps) && (p.steps.length > 0) !== (p.id === "site-phrases") && Array.isArray(p.offWhen)), "a part lacks label, steps or offWhen, or its steps list is empty (or full) wrongly");
  const stepsOf = (id) => PARTS.find((p) => p.id === id)?.steps;
  const DIR_LABEL = "The business's listings on directories and where it ranks in the local pack";
  eq("parts: the directories label says both things it serves, word for word", PARTS.find((p) => p.id === "directories")?.label, DIR_LABEL);
  {   // every other copy of the part labels (the dashboard pill, fixtures, migration seeds) reads the same: no file of apps/ or supabase/ holds the old, shorter label
    const root = path.resolve(SKILL, "..", ".."), hits = [];
    const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name === "node_modules" || e.name === ".git" || e.name === "dist") continue; const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (/\.(tsx?|jsx?|mjs|json|sql|md)$/.test(e.name) && /The business's listings on directories(?! and where it ranks in the local pack)/.test(fs.readFileSync(f, "utf8"))) hits.push(path.relative(root, f)); } };
    for (const d of ["apps", "supabase"]) if (fs.existsSync(path.join(root, d))) walk(path.join(root, d));
    check("parts: no file of apps/ or supabase/ holds the old shorter directories label (one text everywhere)", hits.length === 0, hits.join(", "));
  }
  eq("parts: directories serves capture-directories, collect-reviews, local-rank-import and local", stepsOf("directories"), ["capture-directories", "collect-reviews", "local-rank-import", "local"]);
  eq("parts: site-checks serves snapshot, checker, local and google-crawl", stepsOf("site-checks"), ["snapshot", "checker", "local", "google-crawl"]);
  eq("parts: site-phrases serves no step", stepsOf("site-phrases"), []);
  for (const [rule, ids] of Object.entries(OFF_WHEN)) eq("parts: rule " + rule + " turns off exactly " + ids.join(","), PARTS.filter((p) => p.offWhen.includes(rule)).map((p) => p.id).sort(), [...ids].sort());
  check("parts: every offWhen is a known rule", PARTS.every((p) => p.offWhen.every((r) => r in OFF_WHEN)), "unknown rule in offWhen");
  const pipeIds = PIPELINE.steps.map((s) => s.id);
  check("parts: every listed step exists in pipeline.json", PARTS.every((p) => p.steps.every((s) => pipeIds.includes(s))), PARTS.flatMap((p) => p.steps.filter((s) => !pipeIds.includes(s)).map((s) => p.id + ":" + s)).join(" "));
  eq("parts: the steps that serve no part are exactly the engine steps", pipeIds.filter((s) => !PARTS.some((p) => p.steps.includes(s))).sort(), [...ENGINE_STEPS].sort());
  check("parts: no step listed twice inside one part", PARTS.every((p) => new Set(p.steps).size === p.steps.length), "duplicate step");

  // --- the rules, one fixture each
  eq("rules: full (site, profiles, local, 2 places in 2 states) fires nothing", L.rulesOf(FIX.full).fired, []);
  eq("rules: noSite fires site-none only", L.rulesOf(FIX.noSite).fired, ["site-none"]);
  eq("rules: noProfile fires profile-none only", L.rulesOf(FIX.noProfile).fired, ["profile-none"]);
  eq("rules: notLocal fires not-local only", L.rulesOf(FIX.notLocal).fired, ["not-local"]);
  eq("rules: notLocalOffice fires nothing (a branch office is local whatever the reach; MAPS-PLACE)", L.rulesOf(FIX.notLocalOffice).fired, []);
  eq("rules: one place with a profile and one without fires nothing and says nothing is unknown", L.rulesOf({ ...FIX.full, places: [place("p1", "Fakeville", "CA", URL1), place("p2", "Mockton", "NV", "none")] }), { fired: [], notes: [] });
  eq("rules: no place at all fires profile-none", L.rulesOf(FIX.online).fired.sort(), ["not-local", "profile-none"]);
  eq("rules: every profile unknown does not fire profile-none", L.rulesOf(FIX.unknownProfile).fired, []);
  eq("rules: every profile unknown says so", L.rulesOf(FIX.unknownProfile).notes, ["profile unknown"]);
  eq("rules: unknown beside none does not fire profile-none (never a guess)", L.rulesOf({ ...FIX.full, places: [place("p1", "Fakeville", "CA", "none"), place("p2", "Mockton", "NV", "unknown")] }).fired, []);
  eq("MP1: one-state with one branch and two served cities fires no not-local", L.rulesOf(BR.oneStateBranch).fired, []);
  eq("MP2: one-state with served cities only still fires not-local", L.rulesOf(BR.oneStateServed).fired, ["not-local"]);
  eq("MP3: online with one branch fires no not-local", L.rulesOf(BR.onlineBranch).fired, []);
  { const bp = plan(BR.oneStateBranch); const mp = (id) => row(bp.parts, id); const sp2 = plan(BR.oneStateServed);
    check("MP4: one-state with a branch keeps directories ON and maps OFF by beta only", mp("directories").mode === "ON" && mp("maps").mode === "OFF" && mp("maps").rule === "beta", J([mp("directories"), mp("maps")]));
    check("MP5: one-state with served cities only keeps directories OFF by not-local", row(sp2.parts, "directories").mode === "OFF" && row(sp2.parts, "directories").rule === "not-local", J(row(sp2.parts, "directories"))); }
  eq("rules: reach text of your own is not local", L.rulesOf({ ...FIX.full, reach: "the whole coast road", places: [place("p1", "Fakeville", "CA", URL1, "served")] }).fired, ["not-local"]);
  eq("rules: a position of the site only fires site-none and says profile and reach are unknown", L.rulesOf(FIX.siteOnly), { fired: ["site-none"], notes: ["profile unknown", "reach unknown"] });
  eq("rules: no position fires nothing", L.rulesOf(null).fired, []);

  // --- applies() per part
  const ap = (id, pos, switches = []) => L.applies(id, pos, switches, PARTS);
  check("applies: site-checks is OFF for noSite with rule site-none", ap("site-checks", FIX.noSite).on === false && ap("site-checks", FIX.noSite).rule === "site-none", J(ap("site-checks", FIX.noSite)));
  check("applies: site-checks is ON for full", ap("site-checks", FIX.full).on === true && ap("site-checks", FIX.full).rule === null, J(ap("site-checks", FIX.full)));
  check("applies: listing is OFF for noProfile with rule profile-none", ap("listing", FIX.noProfile).on === false && ap("listing", FIX.noProfile).rule === "profile-none", J(ap("listing", FIX.noProfile)));
  check("applies: listing stays ON for notLocalOffice", ap("listing", FIX.notLocalOffice).on === true, J(ap("listing", FIX.notLocalOffice)));
  check("applies: maps is OFF for notLocal, directories too", ap("maps", FIX.notLocal).rule === "not-local" && ap("directories", FIX.notLocal).rule === "not-local", J([ap("maps", FIX.notLocal), ap("directories", FIX.notLocal)]));
  check("applies: a part object works as well as its id", L.applies(PARTS.find((p) => p.id === "maps"), FIX.notLocal, [], PARTS).on === false, "object form");
  check("applies: demand is ON for every fixture", Object.values(FIX).every((f) => ap("demand", f).on), "demand off somewhere");
  check("applies: an unknown part id throws", !!throws(() => ap("no-such-part", FIX.full)), "no throw");
  check("applies: OFF row gives an OFF BY MANAGER reason", (() => { const a = ap("serp", FIX.full, [sw("serp", "off", "client asked us to leave it")]); return a.on === false && a.by === "manager" && a.rule === null && /^OFF BY MANAGER: client asked us to leave it$/.test(a.reason); })(), J(ap("serp", FIX.full, [sw("serp", "off", "client asked us to leave it")])));
  check("applies: ON row over a rule says ON BY MANAGER over the rule and the reason", (() => { const a = ap("maps", FIX.notLocal, [sw("maps", "on", "serves three towns")]); return a.on === true && a.rule === "not-local" && a.reason === "ON BY MANAGER over not-local: serves three towns" && a.blocked === null; })(), J(ap("maps", FIX.notLocal, [sw("maps", "on", "serves three towns")])));
  check("applies: ON row with the site still none is blocked and names position.site", (() => { const a = ap("site-checks", FIX.noSite, [sw("site-checks", "on", "site goes live Monday")]); return a.on === true && a.blocked === "needs position.site: give the live url"; })(), J(ap("site-checks", FIX.noSite, [sw("site-checks", "on", "site goes live Monday")])));
  check("applies: ON row for site-checks with a url is not blocked", ap("site-checks", FIX.full, [sw("site-checks", "on", "keep it on")]).blocked === null, J(ap("site-checks", FIX.full, [sw("site-checks", "on", "keep it on")])));
  check("applies: ON row for listing with every profile none is blocked and names position.place", /^needs position\.place/.test(ap("listing", FIX.noProfile, [sw("listing", "on", "found a profile")]).blocked || ""), J(ap("listing", FIX.noProfile, [sw("listing", "on", "found a profile")])));
  check("applies: a row for another part changes nothing", ap("maps", FIX.notLocal, [sw("serp", "on")]).on === false, "other row leaked");

  // --- switches are checked
  const bad = (rows) => throws(() => plan(FIX.full, rows));
  check("switches: a row with mode auto is refused (auto is never stored)", bad([sw("serp", "auto")]) instanceof L.PositionError, "no PositionError");
  check("switches: a row with an unknown part is refused", bad([sw("nope", "off")]) instanceof L.PositionError, "no PositionError");
  check("switches: a reason shorter than 3 characters is refused", bad([sw("serp", "off", "no")]) instanceof L.PositionError, "no PositionError");
  check("switches: a reason longer than 200 characters is refused", bad([sw("serp", "off", "x".repeat(201))]) instanceof L.PositionError, "no PositionError");
  check("switches: two rows for one part are refused", bad([sw("serp", "off"), sw("serp", "on")]) instanceof L.PositionError, "no PositionError");
  check("switches: a good list is accepted", bad([sw("serp", "off")]) === null, "refused");

  // --- plan(): parts and steps for each fixture
  const p = {}; for (const [k, f] of Object.entries(FIX)) p[k] = plan(f);
  eq("plan: full has every part ON", off(p.full.parts), []);
  eq("plan: full has every step ON", off(p.full.steps), []);
  eq("plan: full says position given", p.full.position, "given");
  eq("plan: full lists 20 parts", p.full.parts.length, 20);
  eq("plan: noSite turns off exactly the six site parts", off(p.noSite.parts), [...OFF_WHEN["site-none"]].sort());
  eq("plan: noSite turns off exactly the site steps", off(p.noSite.steps), [...SITE_STEPS].sort());
  check("plan: every OFF noSite step carries the rule site-none and a reason (the beta-off steps are MB's)", p.noSite.steps.filter((s) => s.mode === "OFF" && s.rule !== "beta").every((s) => s.rule === "site-none" && s.reason.length > 5 && s.by === "rule"), J(p.noSite.steps.filter((s) => s.mode === "OFF")));
  eq("plan: noProfile turns off the listing part only", off(p.noProfile.parts), ["listing"]);
  eq("plan: noProfile turns off no whole step (the own-listing half is stated by the step)", off(p.noProfile.steps), []);
  eq("plan: noProfile writes the finding has no Google business profile", p.noProfile.findings.map((f) => f.text), ["has no Google business profile"]);
  check("plan: capture-maps is a barred reader: OFF by beta with the bar line for noProfile, notLocal and notLocalOffice, so a part a rule turns off never brings it back", [p.noProfile, p.notLocal, p.notLocalOffice].every((x) => ((r) => r.mode === "OFF" && r.rule === "beta" && r.reason === BETA_WHY.barred)(row(x.steps, "capture-maps"))), J([p.noProfile, p.notLocal, p.notLocalOffice].map((x) => row(x.steps, "capture-maps"))));
  eq("plan: notLocal turns off maps and directories", off(p.notLocal.parts), ["directories", "maps"]);
  eq("plan: notLocal turns off the four local steps whole", off(p.notLocal.steps), [...LOCAL_STEPS].sort());
  check("plan: local stays ON for notLocal and lists the maps half as not applicable: not-local", row(p.notLocal.steps, "local").mode === "ON" && row(p.notLocal.steps, "local").halves.some((h) => h.part === "maps" && h.rule === "not-local"), J(row(p.notLocal.steps, "local")));
  eq("plan: notLocalOffice keeps the listing part ON", row(p.notLocalOffice.parts, "listing").mode, "ON");
  eq("plan: notLocalOffice (a branch) keeps directories ON and its maps part is OFF by beta only, never by not-local (MAPS-PLACE)", [row(p.notLocalOffice.parts, "directories").mode, row(p.notLocalOffice.parts, "maps").mode, row(p.notLocalOffice.parts, "maps").rule], ["ON", "OFF", "beta"]);
  eq("plan: online, no profile, site: local halves are maps, listing, directories", row(p.online.steps, "local").halves.map((h) => h.part), ["maps", "listing", "directories"]);
  eq("plan: online, no profile, no site: local halves are maps, site-checks, listing, directories", row(plan({ ...FIX.online, site: "none" }).steps, "local").halves.map((h) => h.part), ["maps", "site-checks", "listing", "directories"]);
  eq("plan: unknownProfile turns nothing off", off(p.unknownProfile.parts), []);
  eq("plan: unknownProfile states profile unknown", p.unknownProfile.notes, ["profile unknown"]);
  eq("plan: unknownProfile writes no finding", p.unknownProfile.findings, []);
  eq("plan: online (no place, not local) turns off listing, maps and directories", off(p.online.parts), ["directories", "listing", "maps"]);
  eq("plan: siteOnly turns off the site parts and nothing else", off(p.siteOnly.parts), [...OFF_WHEN["site-none"]].sort());
  const none = plan(null);
  eq("plan: no position says not given", none.position, "not given");
  eq("plan: no position has every part ON", off(none.parts), []);
  eq("plan: no position has every step ON", off(none.steps), []);
  eq("plan: no position says profile and reach unknown", none.notes, ["profile unknown", "reach unknown"]);
  eq("plan: a step with no part and no skipWhen is always ON", row(p.noSite.steps, "intake").mode, "ON");
  eq("plan: a step id that no part lists is ON (engine)", row(plan(FIX.noSite, [], { steps: [{ id: "doctor" }] }).steps, "doctor").mode, "ON");
  eq("plan: steps come in the manifest order", p.full.steps.map((s) => s.id), MANIFEST.steps.map((s) => s.id));
  eq("plan: parts come in engine-parts order", p.full.parts.map((x) => x.id), IDS);
  eq("plan: a string skipWhen is read as a one-item list", off(plan(FIX.noSite, [], { steps: [{ id: "snapshot", skipWhen: "site-none" }] }).steps), ["snapshot"]);

  // --- plan(): the manager
  const mOff = plan(FIX.full, [sw("site-checks", "off", "the site is being rebuilt")]);
  eq("manager: OFF turns the part OFF with no rule firing", row(mOff.parts, "site-checks").mode, "OFF");
  eq("manager: the part row says OFF BY MANAGER and the reason", row(mOff.parts, "site-checks").reason, "OFF BY MANAGER: the site is being rebuilt");
  eq("manager: a step whose every part is off by the manager is OFF (snapshot)", row(mOff.steps, "snapshot").mode, "OFF");
  eq("manager: the step row carries the manager's reason", row(mOff.steps, "snapshot").reason, "OFF BY MANAGER: the site is being rebuilt");
  const mOff2 = plan(FIX.full, [sw("maps", "off", "no grid for this client"), sw("listing", "off", "no listing either")]);
  eq("manager: capture-maps is OFF only when both of its parts are off", row(mOff2.steps, "capture-maps").mode, "OFF");
  eq("manager: a barred capture-maps stays OFF by beta when the manager turns only the maps part off", row(plan(FIX.full, [sw("maps", "off", "no grid for this client")]).steps, "capture-maps").rule, "beta");
  const mOn = plan(FIX.noSite, [sw("site-checks", "on", "the site goes live Monday")]);
  eq("manager: ON over site-none with no url makes snapshot BLOCKED", row(mOn.steps, "snapshot").mode, "BLOCKED");
  eq("manager: the BLOCKED step names the question", row(mOn.steps, "snapshot").reason, "needs position.site: give the live url");
  eq("manager: the other site steps stay OFF by the rule", row(mOn.steps, "psi").mode, "OFF");
  eq("manager: the part row says ON BY MANAGER over site-none", row(mOn.parts, "site-checks").reason, "ON BY MANAGER over site-none: the site goes live Monday");
  const mOn2 = plan({ ...FIX.noSite, site: "https://no-site-plumbing.test/" }, [sw("site-checks", "on", "keep it on")]);
  eq("manager: ON with a url is ON and runs", row(mOn2.steps, "snapshot").mode, "ON");
  const mOn3 = plan(FIX.notLocal, [sw("maps", "on", "serves three towns")]);
  eq("manager: ON over not-local runs the grid steps (no fact is missing)", [row(mOn3.steps, "city-centres").mode, row(mOn3.steps, "local-grid-plan").mode], ["ON", "ON"]);
  eq("manager: ON over not-local leaves the directories steps OFF", row(mOn3.steps, "capture-directories").mode, "OFF");
  eq("manager: a part with no row is auto (the rule decides)", row(plan(FIX.noSite, [sw("serp", "off", "just so")]).parts, "speed").rule, "site-none");
  eq("manager: ON with no rule firing says ON BY MANAGER", row(plan(FIX.full, [sw("ads", "on", "keep ads on")]).parts, "ads").reason, "ON BY MANAGER: keep ads on");

  // --- the real pipeline.json: plan() per fixture, and the skipWhen lists agree with the parts
  const real = (pos, switches = []) => L.plan(pos, switches, PIPELINE, PARTS);
  const SITE_REAL = ["snapshot", "psi", "crux", "google-crawl", "checker", "search-console", "collect-index", "index-import", "authority-anchors"];
  const LOCAL_REAL = ["city-centres", "local-grid-plan", "capture-maps", "collect-maps", "local-grid-import", "capture-directories", "local-rank-import"];
  // its --maps-only run does only the grid; nothing gathers the listing of a not-local business: job row LISTING-NOT-LOCAL
  const SKIP_KEEPS = { "capture-maps": { "not-local": ["listing"] } };
  const sorted = (a) => [...a].sort();
  eq("real: full turns no step off", off(real(FIX.full).steps), []);
  eq("real: noSite turns off the nine site steps", off(real(FIX.noSite).steps), sorted(SITE_REAL));
  eq("real: noProfile turns off no whole step", off(real(FIX.noProfile).steps), []);
  eq("real: notLocal turns off the seven local-area steps", off(real(FIX.notLocal).steps), sorted(LOCAL_REAL));
  eq("real: notLocalOffice (a branch) turns off none of the six by rule; capture-maps is barred (beta); its own listing stays ON in local", [off(real(FIX.notLocalOffice).steps), row(real(FIX.notLocalOffice).steps, "capture-maps").rule, row(real(FIX.notLocalOffice).steps, "local").mode], [[], "beta", "ON"]);
  eq("real: unknownProfile turns no step off", off(real(FIX.unknownProfile).steps), []);
  eq("real: online turns off the seven local-area steps", off(real(FIX.online).steps), sorted(LOCAL_REAL));
  eq("real: siteOnly (an old run folder) turns off the nine site steps", off(real(FIX.siteOnly).steps), sorted(SITE_REAL));
  eq("real: no position turns no step off", off(real(null).steps), []);
  eq("real: no site and not local together turn off both lists", off(real({ ...FIX.noSite, reach: "country", places: [place("p1", "Fakeville", "CA", URL1, "served")] }).steps), sorted([...SITE_REAL, ...LOCAL_REAL]));
  check("real: local is ON in every fixture; capture-collect, collect-reviews and capture-maps are OFF in every fixture (barred, or off by the position's own rule)", Object.values(FIX).every((f) => row(real(f).steps, "local").mode === "ON" && ["capture-collect", "collect-reviews", "capture-maps"].every((id) => row(real(f).steps, id).mode === "OFF")), Object.entries(FIX).map(([name, f]) => name + ":" + ["local", "capture-collect", "collect-reviews", "capture-maps"].map((id) => row(real(f).steps, id).mode).join("/")).join(" "));
  eq("real: CHAIN-1 the steps OFF with the bar line are exactly the 14 barred readers", real(FIX.full).steps.filter((s) => s.reason === BETA_WHY.barred).map((s) => s.id).sort(), [...BARRED].sort());
  check("real: CHAIN-1 a manager ON over a barred reader's part runs it again", row(real(FIX.full, [sw("serp", "on", "a person reads it now")]).steps, "collect-serp").mode === "ON", J(row(real(FIX.full, [sw("serp", "on", "a person reads it now")]).steps, "collect-serp")));
  check("real: CHAIN-1 a no-site business runs no barred reader either (the index part off by site-none does not bring capture-collect back)", BARRED.every((id) => row(real(FIX.noSite).steps, id).mode === "OFF"), J(BARRED.filter((id) => row(real(FIX.noSite).steps, id).mode !== "OFF")));
  eq("real: the plan has one row per step of pipeline.json, in its order", real(FIX.full).steps.map((s) => s.id), pipeIds);
  // EXACT BOTH WAYS for a named exception: the parts the rule leaves ON must EQUAL the named list; every other step and rule: the rule turns off every part the step serves
  const keptOf = (s, r) => PARTS.filter((p) => p.steps.includes(s.id) && !p.offWhen.includes(r)).map((p) => p.id).sort();
  check("real: every skipWhen rule of a step turns off EVERY part that step serves, except the named SKIP_KEEPS, which keep exactly the parts named", PIPELINE.steps.every((s) => (Array.isArray(s.skipWhen) ? s.skipWhen : []).every((r) => PARTS.some((p) => p.steps.includes(s.id)) && J(keptOf(s, r)) === J([...(SKIP_KEEPS[s.id]?.[r] || [])].sort()))) && Object.entries(SKIP_KEEPS).every(([id, rules]) => Object.keys(rules).every((r) => { const s = PIPELINE.steps.find((x) => x.id === id); return s && Array.isArray(s.skipWhen) && s.skipWhen.includes(r); })), PIPELINE.steps.filter((s) => s.skipWhen).map((s) => s.id + ":" + (s.skipWhen || []).map((r) => r + "=>" + keptOf(s, r).join("+")).join(",")).join(" "));
  check("real: a step whose every part a rule turns off carries that rule in its skipWhen (a mixed step does not)", PIPELINE.steps.every((s) => { const mine = PARTS.filter((p) => p.steps.includes(s.id)); return !mine.length || RULES_ALL.every((r) => !mine.every((p) => p.offWhen.includes(r)) || (Array.isArray(s.skipWhen) && s.skipWhen.includes(r))); }), PIPELINE.steps.map((s) => s.id).filter((id) => { const s = PIPELINE.steps.find((x) => x.id === id), mine = PARTS.filter((p) => p.steps.includes(id)); return mine.length && RULES_ALL.some((r) => mine.every((p) => p.offWhen.includes(r)) && !(Array.isArray(s.skipWhen) && s.skipWhen.includes(r))); }).join(" "));
  eq("real: the manager's OFF on the ai part turns off the five assistant steps", off(real(FIX.full, [sw("ai", "off", "no assistants for this client")]).steps), sorted(["ai-prompt", "ai-lock", "ai-ask", "ai-count", "ai-import"]));
  eq("real: the manager's ON on site-checks for a no-site business makes snapshot and checker BLOCKED naming position.site and leaves the other site steps OFF", [row(real(FIX.noSite, [sw("site-checks", "on", "live Monday")]).steps, "snapshot").mode, row(real(FIX.noSite, [sw("site-checks", "on", "live Monday")]).steps, "checker").reason, row(real(FIX.noSite, [sw("site-checks", "on", "live Monday")]).steps, "psi").mode], ["BLOCKED", "needs position.site: give the live url", "OFF"]);
  // --- C1: Reddit is not in the beta: the forums part is OFF by one key on its row (engine-parts.json "beta": "off"), SKIPPED with its reason, never BLOCKED; a manager's word still wins
  {
    const fp = () => PARTS.find((p) => p.id === "forums"), pl = (sws = []) => real(FIX.full, sws), fr = (rows) => row(rows, "forums");
    const ap = L.applies("forums", FIX.full, [], PARTS);
    check("C1: forums is OFF by beta with its reason, never BLOCKED", fp().beta === "off" && ap.on === false && ap.rule === "beta" && ap.by === "rule" && ap.blocked === null && /^Reddit is not in the beta/.test(ap.reason || "") && fr(pl().steps).mode === "OFF" && fr(pl().steps).rule === "beta" && fr(pl().steps).reason === ap.reason, J([ap, fr(pl().steps)]));
    const on = L.applies("forums", FIX.full, [sw("forums", "on", "Reddit key is set")], PARTS);
    check("C1: a manager ON wins over beta", on.on === true && on.by === "manager" && on.blocked === null && fr(pl([sw("forums", "on", "Reddit key is set")]).steps).mode === "ON", J(on));
    const offm = L.applies("forums", FIX.full, [sw("forums", "off", "no forums for this client")], PARTS);
    check("C1: a manager OFF over beta keeps the manager's reason", offm.on === false && offm.by === "manager" && offm.reason === "OFF BY MANAGER: no forums for this client" && offm.rule === null, J(offm));
    const badBeta = throws(() => L.validateParts(PARTS.map((p) => (p.id === "forums" ? { ...p, beta: "on" } : p))));
    check("C1: a beta value other than off is refused", badBeta instanceof L.PositionError && /forums/.test(badBeta.message), badBeta && badBeta.message);
    const badRule = throws(() => L.validateParts(PARTS.map((p) => (p.id === "forums" ? { ...p, offWhen: ["beta"] } : p))));
    check("C1: beta is refused as an offWhen rule", badRule instanceof L.PositionError && /beta/.test(badRule.message), badRule && badRule.message);
  }
  // --- MB: Maps is not in the beta (owner 2026-12-08: it opens later, by a measurement): part maps is OFF by the beta key with its own betaWhy; the grid steps are SKIPPED with that line, never BLOCKED for query templates; capture-maps and local (mixed steps) stay ON
  {
    const mp = () => PARTS.find((p) => p.id === "maps"), fp = () => PARTS.find((p) => p.id === "forums");
    const GRID_ONLY = ["city-centres", "local-grid-plan", "collect-maps", "local-grid-import"];
    check("MB1: part maps has the beta key and the maps line word for word as its betaWhy", mp().beta === "off" && mp().betaWhy === BETA_WHY.maps, J([mp().beta, mp().betaWhy]));
    check("MB2: part forums keeps its Reddit line word for word as its betaWhy", fp().beta === "off" && fp().betaWhy === BETA_WHY.forums && L.applies("forums", FIX.full, [], PARTS).reason === BETA_WHY.forums, J([fp().betaWhy, L.applies("forums", FIX.full, [], PARTS).reason]));
    const noWhy = (v) => throws(() => L.validateParts(PARTS.map((p) => { if (p.id !== "maps") return p; const { betaWhy, ...rest } = p; return v === undefined ? rest : { ...rest, betaWhy: v }; })));
    const e0 = noWhy(undefined), e1 = noWhy("   "), e2 = noWhy(7);
    check("MB3: a beta-off part with no betaWhy, a blank one or a non-text one is refused, naming the part", [e0, e1, e2].every((e) => e instanceof L.PositionError && /maps/.test(e.message) && /betaWhy/.test(e.message)), J([e0 && e0.message, e1 && e1.message, e2 && e2.message]));
    for (const [name, pos] of [["a local business with a site", FIX.full], ["a business with no site", FIX.noSite]]) {
      const rs = real(pos).steps;
      check("MB4: " + name + ": the grid steps are OFF by beta, never BLOCKED; collect-maps with the bar line, the others with the maps line", GRID_ONLY.every((id) => row(rs, id).mode === "OFF" && row(rs, id).rule === "beta" && row(rs, id).reason === (id === "collect-maps" ? BETA_WHY.barred : BETA_WHY.maps) && row(rs, id).by === "rule"), J(GRID_ONLY.map((id) => row(rs, id))));
      const cm = row(rs, "capture-maps"), lc = row(rs, "local");
      check("MB5: " + name + ": capture-maps is OFF with the bar line; local stays ON (not BLOCKED by local-grid-plan)", cm.mode === "OFF" && cm.rule === "beta" && cm.reason === BETA_WHY.barred && lc.mode === "ON", J([cm, lc.mode]));
      eq("MB6: " + name + ": the steps OFF by beta are exactly the four grid steps, forums, the two hand-sitting steps (HC) and the barred readers (CHAIN-1)", rs.filter((s) => s.mode === "OFF" && s.rule === "beta").map((s) => s.id).sort(), [...new Set([...GRID_ONLY, "forums", "ai-count", "ai-import", ...BARRED.filter((id) => !(name.includes("no site") && ["google-crawl", "collect-index"].includes(id)))])].sort());
    }
    const rl = real(FIX.noSite, [sw("maps", "on", "serves three towns")]).steps;
    check("MB7: a manager ON over the beta key runs the grid steps again", GRID_ONLY.every((id) => row(rl, id).mode === "ON"), J(GRID_ONLY.map((id) => row(rl, id).mode)));
    check("MB8: a business that is not local keeps the rule not-local for the maps part (the position rule is read before the beta key)", L.applies("maps", FIX.notLocal, [], PARTS).rule === "not-local" && L.applies("maps", FIX.full, [], PARTS).rule === "beta", J([L.applies("maps", FIX.notLocal, [], PARTS).rule, L.applies("maps", FIX.full, [], PARTS).rule]));
    // city-centres feeds only the grid: it is in part maps alone, and no other step reads cities.json or waits for it, so seeds and every other step run without it
    const readers = PIPELINE.steps.filter((s) => JSON.stringify([s.inputs, s.dependsOn]).includes("cities.json") || (s.dependsOn || []).includes("city-centres")).map((s) => s.id).sort();
    eq("MB9: city-centres is in the part maps alone", PARTS.filter((p) => p.steps.includes("city-centres")).map((p) => p.id), ["maps"]);
    eq("MB10: the only steps that read cities.json or wait for city-centres are the grid's own, which part maps turns off with it", readers, ["local-grid-plan"]);
  }
  // --- HC: the hand sitting for AI answers is not in the beta (owner 2026-12-06 12:09; HEAD 2026-12-08 11:38): part ai keeps its pill ON and its three engine steps, and names ai-count and ai-import in betaSteps with one line; plan() turns just those two steps OFF by beta, so they are SKIPPED with the line, never BLOCKED for the sitting, and the steps after them are not chained to it
  {
    const ap = () => PARTS.find((p) => p.id === "ai"), HOLD = ["ai-count", "ai-import"], KEEP = ["ai-prompt", "ai-lock", "ai-ask"];
    check("HC1: part ai names exactly ai-ask (the bar line, CHAIN-1), ai-count and ai-import (the hand-sitting line) in betaSteps, word for word, and has no whole-part beta key", J(Object.keys(ap().betaSteps || {}).sort()) === J(["ai-ask", ...HOLD]) && ap().betaSteps["ai-ask"] === BETA_WHY.barred && HOLD.every((id) => ap().betaSteps[id] === BETA_WHY.sitting) && ap().beta === undefined, J(ap()));
    const pill = L.applies("ai", FIX.full, [], PARTS);
    check("HC2: part ai stays ON as a pill (no rule, no reason, not blocked)", pill.on === true && pill.mode === "ON" && pill.rule === null && pill.reason === null && pill.by === null && pill.blocked === null, J(pill));
    for (const [name, pos] of [["a local business with a site", FIX.full], ["a business with no site", FIX.noSite]]) {
      const rs = real(pos).steps;
      check("HC3: " + name + ": ai-count and ai-import are OFF by beta with the hand-sitting line, never BLOCKED", HOLD.every((id) => row(rs, id).mode === "OFF" && row(rs, id).rule === "beta" && row(rs, id).reason === BETA_WHY.sitting && row(rs, id).by === "rule"), J(HOLD.map((id) => row(rs, id))));
      check("HC4: " + name + ": ai-prompt and ai-lock stay ON, ai-ask is barred; report-live and verify are ON, not chained to the sitting", ["ai-prompt", "ai-lock", "report-live", "verify"].every((id) => row(rs, id).mode === "ON") && row(rs, "ai-ask").rule === "beta", J([...KEEP, "report-live", "verify"].map((id) => [id, row(rs, id).mode])));
    }
    check("HC5: the manifest still chains ai-import to ai-count and report-live and verify to them (the plan skips the sitting, the chain is not cut)", PIPELINE.steps.find((s) => s.id === "ai-import").dependsOn.includes("ai-count") && PIPELINE.steps.find((s) => s.id === "report-live").dependsOn.includes("ai-import") && PIPELINE.steps.find((s) => s.id === "verify").dependsOn.includes("ai-count"), "a dependsOn changed");
    const mon = real(FIX.full, [sw("ai", "on", "a hand sitting is booked")]).steps, moff = real(FIX.full, [sw("ai", "off", "no assistants for this client")]).steps;
    check("HC6: a manager ON over the hand-sitting key runs ai-count and ai-import again; a manager OFF keeps the manager's reason", HOLD.every((id) => row(mon, id).mode === "ON" && row(moff, id).mode === "OFF" && row(moff, id).rule === null && row(moff, id).by === "manager" && row(moff, id).reason === "OFF BY MANAGER: no assistants for this client"), J(HOLD.map((id) => [row(mon, id).mode, row(moff, id)])));
    const bad = (betaSteps) => throws(() => L.validateParts(PARTS.map((p) => (p.id === "ai" ? { ...p, betaSteps } : p))));
    const eStep = bad({ "ai-count": BETA_WHY.sitting, "psi": BETA_WHY.sitting });
    check("HC7: a betaSteps entry naming a step the part does not hold is refused, naming the part and the step", eStep instanceof L.PositionError && /ai/.test(eStep.message) && /psi/.test(eStep.message) && /betaSteps/.test(eStep.message), eStep && eStep.message);
    const eLine = [bad({ "ai-count": "" }), bad({ "ai-count": "   " }), bad({ "ai-count": 7 })];
    check("HC8: a betaSteps entry with an empty, blank or non-text line is refused, naming the part and the step", eLine.every((e) => e instanceof L.PositionError && /ai/.test(e.message) && /ai-count/.test(e.message) && /betaSteps/.test(e.message)), J(eLine.map((e) => e && e.message)));
    const eShape = [bad(["ai-count"]), bad("ai-count")];
    check("HC9: betaSteps that is not a map of step to line is refused", eShape.every((e) => e instanceof L.PositionError && /betaSteps/.test(e.message) && /not a map/.test(e.message)), J(eShape.map((e) => e && e.message)));
  }
  // --- readPositionFiles(pewp): the one reader of position.json and switches.json (start.mjs, live-target.mjs and the profile read through it)
  {
    const D = testTmp("pewp-readpos-"), at = (n, o) => { fs.mkdirSync(D, { recursive: true }); fs.writeFileSync(path.join(D, n), typeof o === "string" ? o : JSON.stringify(o)); };
    const E1 = path.join(D, "empty"); fs.mkdirSync(E1, { recursive: true });
    eq("read: no files is no position and no switches", (({ position, switches }) => ({ position, switches }))(L.readPositionFiles(E1)), { position: null, switches: [] });
    at("position.json", { position: { site: "none", reach: "local" }, answers: [] });
    eq("read: the file position.mjs writes ({ position, answers }) gives its position", L.readPositionFiles(D).position, { site: "none", reach: "local" });
    at("position.json", { position: null, answers: [] });
    eq("read: a { position: null, answers } file is not a given position", L.readPositionFiles(D).position, null);
    at("position.json", { site: "none", reach: "online" });
    eq("read: a bare position object is read as it is", L.readPositionFiles(D).position, { site: "none", reach: "online" });
    at("switches.json", [{ part: "ai", mode: "off", reason: "no assistants for this client", by_staff: "Test Staff", at: "2026-12-03T10:00:00Z" }]);
    eq("read: switches.json is the raw list of rows", L.readPositionFiles(D).switches.map((s) => s.part), ["ai"]);
    eq("read: it says which files it read", Object.keys(L.readPositionFiles(D).files), ["position", "switches"]);
    at("position.json", "{ not json");
    const bad1 = throws(() => L.readPositionFiles(D));
    check("read: a position.json that is not JSON is refused by name (PositionError)", bad1 instanceof L.PositionError && /position\.json/.test(bad1.message), bad1 && bad1.message);
    at("position.json", ["site"]);
    const bad2 = throws(() => L.readPositionFiles(D));
    check("read: a position.json that holds a list is refused by name", bad2 instanceof L.PositionError && /position\.json/.test(bad2.message), bad2 && bad2.message);
    at("position.json", { site: "none" }); at("switches.json", { part: "ai" });
    const bad3 = throws(() => L.readPositionFiles(D));
    check("read: a switches.json that is not a list is refused by name", bad3 instanceof L.PositionError && /switches\.json/.test(bad3.message), bad3 && bad3.message);
    fs.rmSync(D, { recursive: true, force: true, maxRetries: 5 });
  }

  // --- A6: the parts list and PLATFORM's migration 56 hold the same 20 ids (the line tagged "-- engine-parts:"); a missing file or line is a FAIL, never a skip
  const MIG = path.resolve(SKILL, "..", "..", "supabase", "migrations", "20261204000056_beta_tables.sql");
  const migText = fs.existsSync(MIG) ? fs.readFileSync(MIG, "utf8") : null;
  const fromSql = typeof L.migrationParts === "function" ? L.migrationParts : () => null;
  check("parity: migration 56 exists and holds one line tagged '-- engine-parts:'", migText !== null && fromSql(migText) !== null, "file " + MIG + (migText === null ? " is missing" : " has no (or two) tagged line(s)"));
  eq("parity: the ids of the tagged line in migration 56 are the 20 ids of engine-parts.json, in order", migText === null ? null : fromSql(migText), PARTS.map((p) => p.id));
  check("parity: fails closed: a migration with no tagged line gives no ids (null), and so does one with two", fromSql("create table t();\n  v constant text[] := array['a'];\n") === null && fromSql("x array['a'];   -- engine-parts:\ny array['b'];   -- engine-parts:\n") === null, "");
  eq("parity: the parser reads the ids of one tagged line, in order", fromSql("  v constant text[] := array['b', 'a', 'c-d'];   -- engine-parts:\n"), ["b", "a", "c-d"]);

  // --- POSITION-OF: positionOf(answers) is the one builder of the position object (position.mjs, PLATFORM's take.mjs and staff-beta all call it); it needs no node: API
  {
    const AT = "2026-12-04T10:00:00.000Z";
    const ans = (question, value, item = "") => ({ question, item, value, source: "told" });   // the frozen shape: no at, no confirmed, no by_*
    const pl = (id, v) => ans("position.place", { kind: "branch", city: "Springfield", state: "IL", address: "1 Invented Way", profile: "none", ...v }, id);
    const base = () => [ans("position.industry", "invented-bakery"), ans("position.type", "cake studio"), ans("position.site", "https://invented-loaves.test"), ans("position.reach", "several-states"), ans("position.states", ["IL", "MO"])];
    const withPlaces = [...base(), pl("p1", {}), pl("p2", { kind: "served", city: "St Louis", state: "MO", address: null, profile: "unknown" })];
    const noPlaces = base();
    const tmpP = testTmp("pewp-posof-"), ind = path.join(tmpP, "industries"); fs.mkdirSync(ind);
    fs.writeFileSync(path.join(ind, "invented-bakery.json"), JSON.stringify({ name: "invented-bakery", types: ["bread bakery", "cake studio"] }));
    process.env.PEWP_PROFILE_INPUTS ??= path.join(SKILL, "schemas", "profile-inputs.json");
    const PI = await import(pathToFileURL(path.join(dir, "profile-inputs.mjs")).href + "?t=" + Math.random());
    const PO = await import(pathToFileURL(path.join(dir, "position.mjs")).href + "?t=" + Math.random());
    const viaCheck = (rows) => PO.checkAnswers(rows.map((r) => ({ ...r, evidence: null, by_staff: "00000000-0000-4000-8000-000000000001", by_step: null, at: AT, confirmed: null })), PI.loadContract(), ind);
    const po = (rows) => { if (typeof L.positionOf !== "function") return "positionOf is not exported"; try { return L.positionOf(rows); } catch (e) { return "positionOf threw: " + e.message; } };
    const fixed = (rows, places) => ({ industry: "invented-bakery", type: "cake studio", site: "https://invented-loaves.test", reach: "several-states", states: ["IL", "MO"], cities: [], serves: [], showsAddress: null, licenceStates: [], country: "US", language: "en", places });
    const c1 = viaCheck(withPlaces), c0 = viaCheck(noPlaces);
    check("POSITION-OF P1: the fixtures pass checkAnswers (no fault), so the comparison is on a real position", c1.errors.length === 0 && c0.errors.length === 0, J(c1.errors) + J(c0.errors));
    eq("POSITION-OF P1: positionOf on the frozen shape equals checkAnswers' position (2 places)", po(withPlaces), c1.position);
    eq("POSITION-OF P1: positionOf on the frozen shape equals checkAnswers' position (no place)", po(noPlaces), c0.position);
    eq("POSITION-OF P1: the position is the object spelled out: defaults US, en, [] and showsAddress null; places in order", po(withPlaces), fixed(withPlaces, [{ id: "p1", kind: "branch", city: "Springfield", state: "IL", address: "1 Invented Way", profile: "none" }, { id: "p2", kind: "served", city: "St Louis", state: "MO", address: null, profile: "unknown" }]));
    { const f0 = fixed(noPlaces, undefined); delete f0.places; eq("POSITION-OF P1: with no place row there is no places key at all", po(noPlaces), f0); }
    for (const bad of [null, undefined, "x", 7, { a: 1 }]) eq("POSITION-OF P2: input " + J(bad) + " (not a list) gives the all-defaults object, no places key", po(bad), { industry: undefined, type: undefined, site: undefined, reach: undefined, states: [], cities: [], serves: [], showsAddress: null, licenceStates: [], country: "US", language: "en" });
    const odd = [null, ans("profile.x", "nope"), 5, "row", { item: "no question" }, ans("position.site", "https://no-at.test")];   // the last row has no at
    let out2 = null, thrown = null;
    try { out2 = L.positionOf(odd); } catch (e) { thrown = e; }
    check("POSITION-OF P2: a null row, a non-position row and a row with no at: no throw", thrown === null, thrown && thrown.message);
    check("POSITION-OF P2: the null, the profile.x and the junk rows are ignored; the row with no at is read", out2 && out2.site === "https://no-at.test" && out2.places === undefined && out2.industry === undefined, J(out2));
    const later = [...withPlaces, ans("position.reach", "local"), ans("position.site", "https://later.test"), pl("p3", { city: "Alton" })];
    const out3 = po(later);
    check("POSITION-OF P3: places keep id = item and their order (3 places)", J(out3?.places?.map?.((p) => p.id)) === J(["p1", "p2", "p3"]) && out3.places[2].city === "Alton" && out3.places[0].city === "Springfield", J(out3?.places));
    check("POSITION-OF P3: a later answer to a non-place question wins (reach, site)", out3?.reach === "local" && out3?.site === "https://later.test", J(out3));
    check("POSITION-OF P3: a place whose value is not an object keeps its id only", J(po([ans("position.place", "nope", "p9")])?.places) === J([{ id: "p9" }]), J(po([ans("position.place", "nope", "p9")])));
    // P4: a child node whose node:fs, node:url and node:path throw on any use loads lib-position.mjs, calls positionOf and applies (parts handed in): exit 0
    const kid = path.join(tmpP, "kid"); fs.mkdirSync(kid);
    fs.writeFileSync(path.join(kid, "register.mjs"), 'import { register } from "node:module";\nregister(new URL("./hooks.mjs", import.meta.url));\n');
    fs.writeFileSync(path.join(kid, "hooks.mjs"), [
      'const BAD = new Set(["node:fs", "node:url", "node:path"]);',
      'export async function resolve(spec, ctx, next) { if (BAD.has(spec)) return { url: "poison:" + spec.slice(5), shortCircuit: true }; return next(spec, ctx); }',
      'export async function load(url, ctx, next) {',
      '  if (!url.startsWith("poison:")) return next(url, ctx);',
      'const NAMES = { fs: ["readFileSync", "existsSync", "writeFileSync", "readdirSync", "statSync"], url: ["fileURLToPath", "pathToFileURL"], path: ["join", "dirname", "resolve", "basename", "extname"] };',
      '  const names = NAMES[url.slice(7)];',
      '  const boom = "(() => { throw new Error(\\"POISON: " + url + " was used\\"); })";',
      '  const src = "const boom = " + boom + ";\\nexport default new Proxy(boom, { get() { boom(); }, apply() { boom(); } });\\n" + names.map((n) => "export const " + n + " = new Proxy(boom, { get() { boom(); }, apply() { boom(); } });").join("\\n");',
      '  return { format: "module", source: src, shortCircuit: true };',
      '}', ''].join("\n"));
    fs.writeFileSync(path.join(kid, "child.mjs"), [
      'const L = await import(process.argv[2]);',
      'const parts = JSON.parse(process.argv[3]);',
      'const pos = L.positionOf([{ question: "position.site", item: "", value: "none" }, { question: "position.reach", item: "", value: "online" }]);',
      'const a = L.applies("site-checks", pos, [], parts);',
      'if (pos.site !== "none" || pos.country !== "US" || a.on !== false || a.rule !== "site-none") { console.log("WRONG " + JSON.stringify([pos, a])); process.exit(4); }',
      'console.log("OK"); process.exit(0);', ''].join("\n"));
    const lpUrl = pathToFileURL(path.join(dir, "lib-position.mjs")).href;
    const k = spawnSync(process.execPath, ["--import", pathToFileURL(path.join(kid, "register.mjs")).href, path.join(kid, "child.mjs"), lpUrl, J(PARTS)], { cwd: tmpP, encoding: "utf8", timeout: 60000 });
    check("POSITION-OF P4: with node:fs, node:url and node:path poisoned, lib-position.mjs loads and positionOf and applies run: exit 0", k.status === 0 && /^OK/.test(k.stdout), "exit " + k.status + " " + String(k.stdout).slice(0, 200) + String(k.stderr).slice(0, 400));
    fs.writeFileSync(path.join(kid, "probe.mjs"), 'import path from "node:path";\npath.dirname("x");\n');
    const poisonProbe = spawnSync(process.execPath, ["--import", pathToFileURL(path.join(kid, "register.mjs")).href, path.join(kid, "probe.mjs")], { cwd: tmpP, encoding: "utf8", timeout: 60000 });
    check("POSITION-OF P4: the poison works: a use of node:path in the same child throws", poisonProbe.status !== 0 && /POISON/.test(poisonProbe.stderr), "exit " + poisonProbe.status + " " + String(poisonProbe.stderr).slice(0, 300));
    // P5: half-filled answers fire no rule from a default (no place row = no places key, so profile-none never fires on a fact nobody gave)
    const fa = typeof L.positionOf === "function" ? L.rulesOf(po([ans("position.reach", "online")])).fired : "positionOf is not exported", fb = typeof L.positionOf === "function" ? L.rulesOf(po([])).fired : "positionOf is not exported";
    check("POSITION-OF P5: half-filled answers fire no rule from a default (A: reach online, no place row: not-local fires, profile-none does not)", Array.isArray(fa) && fa.includes("not-local") && !fa.includes("profile-none"), J(fa));
    check("POSITION-OF P5: half-filled answers fire no rule from a default (B: no row at all: nothing fires)", Array.isArray(fb) && fb.length === 0, J(fb));
  }
  return results;
}

// Each mutant breaks one line of lib-position.mjs; the named assertions must turn red.
const dropLocal = (id) => (parts) => parts.map((p) => (p.id === id ? { ...p, steps: p.steps.filter((s) => s !== "local") } : p));
const MUTANTS = [
  { name: "parts: directories drops local", patches: [], parts: dropLocal("directories"), expect: [/^parts: directories serves/, /^plan: online, no profile, site: local halves/] },
  { name: "parts: directories drops local-rank-import", patches: [], parts: (parts) => parts.map((p) => (p.id === "directories" ? { ...p, steps: p.steps.filter((s) => s !== "local-rank-import") } : p)), expect: [/^parts: directories serves/, /^parts: the steps that serve no part/, /^real: every skipWhen rule/] },
  { name: "parts: the directories label goes back to the old text", patches: [], parts: (parts) => parts.map((p) => (p.id === "directories" ? { ...p, label: "The business's listings on directories" } : p)), expect: [/^parts: the directories label says both/] },
  { name: "parts: local-rank-import moves off directories to listing", patches: [], parts: (parts) => parts.map((p) => (p.id === "directories" ? { ...p, steps: p.steps.filter((s) => s !== "local-rank-import") } : p.id === "listing" ? { ...p, steps: [...p.steps, "local-rank-import"] } : p)), expect: [/^parts: directories serves/, /^real: every skipWhen rule/] },
  { name: "parts: site-checks drops local", patches: [], parts: dropLocal("site-checks"), expect: [/^parts: site-checks serves/, /^plan: online, no profile, no site: local halves/] },
  { name: "parts: site-phrases takes autocomplete-import back", patches: [], parts: (parts) => parts.map((p) => (p.id === "site-phrases" ? { ...p, steps: ["autocomplete-import"] } : p)), expect: [/^parts: site-phrases serves no step/, /^parts: each has a label/] },
  { name: "parts: forums has an empty steps list", patches: [], parts: (parts) => parts.map((p) => (p.id === "forums" ? { ...p, steps: [] } : p)), expect: [/^parts: each has a label/, /^parts: the steps that serve no part/] },
  { name: "the beta key is ignored", patches: [{ file: "lib-position.mjs", from: "if (p.beta === \"off\") return out(", to: "if (false) return out(" }], expect: [/^C1: forums is OFF by beta/] },
  { name: "a manager ON loses to beta", patches: [{ file: "lib-position.mjs", from: "if (row && row.mode === \"on\") return hit ?", to: "if (row && row.mode === \"on\" && p.beta !== \"off\") return hit ?" }], expect: [/^C1: a manager ON wins over beta/] },
  { name: "a bad beta value is accepted", patches: [{ file: "lib-position.mjs", from: "if (p.beta !== undefined && p.beta !== \"off\") throw", to: "if (false) throw" }], expect: [/^C1: a beta value other than off is refused/] },
  { name: "cross: profile-none never fires", patches: [{ file: "lib-position.mjs", from: "else fired.push(\"profile-none\");", to: "else { /* never */ }" }], expect: [/^rules: noProfile fires profile-none only/, /^plan: noProfile writes the finding/] },
  { name: "site-none never fires", patches: [{ file: "lib-position.mjs", from: "if (position.site === \"none\") fired.push(\"site-none\");", to: "if (false) fired.push(\"site-none\");" }], expect: [/^rules: noSite fires site-none only/, /^plan: noSite turns off exactly the six/] },
  { name: "profile-none never fires", patches: [{ file: "lib-position.mjs", from: "else fired.push(\"profile-none\");", to: "else { /* never */ }" }], expect: [/^rules: noProfile fires profile-none only/, /^plan: noProfile turns off the listing part only/] },
  { name: "MP: a branch no longer makes a business local", patches: [{ file: "lib-position.mjs", from: "if (reach !== \"local\" && !hasBranch) fired.push(\"not-local\");", to: "if (reach !== \"local\") fired.push(\"not-local\");" }], expect: [/^MP1:/, /^MP3:/, /^MP4:/] },
  { name: "not-local never fires", patches: [{ file: "lib-position.mjs", from: "if (reach !== \"local\" && !hasBranch) fired.push(\"not-local\");", to: "if (false) fired.push(\"not-local\");" }], expect: [/^rules: notLocal fires not-local only/, /^plan: notLocal turns off maps and directories/] },
  { name: "an unknown profile counts as none (a guess)", patches: [{ file: "lib-position.mjs", from: "else if (profiles.some((v) => !(v === \"none\"))) notes.push(\"profile unknown\");", to: "else if (false) notes.push(\"profile unknown\");" }], expect: [/^rules: every profile unknown does not fire profile-none/] },
  { name: "one place with a profile is not enough", patches: [{ file: "lib-position.mjs", from: "if (profiles.some(isUrl))", to: "if (profiles.every(isUrl))" }], expect: [/^rules: one place with a profile and one without fires nothing/] },
  { name: "a reach nobody gave counts as not local", patches: [{ file: "lib-position.mjs", from: "else notes.push(\"reach unknown\");", to: "else fired.push(\"not-local\");" }], expect: [/^rules: a position of the site only fires site-none/] },
  { name: "the manager's OFF is ignored", patches: [{ file: "lib-position.mjs", from: "if (row && row.mode === \"off\") return out(", to: "if (false) return out(" }], expect: [/^applies: OFF row gives an OFF BY MANAGER reason/, /^manager: OFF turns the part OFF/] },
  { name: "the manager's ON loses to the rule", patches: [{ file: "lib-position.mjs", from: "if (row && row.mode === \"on\") return hit ?", to: "if (false) return hit ?" }], expect: [/^applies: ON row over a rule says ON BY MANAGER/] },
  { name: "the missing fact is not named", patches: [{ file: "lib-position.mjs", from: "MISSING_FACT[hit] ?? null)", to: "null)" }], expect: [/^applies: ON row with the site still none is blocked/, /^manager: ON over site-none with no url makes snapshot BLOCKED/] },
  { name: "applies ignores offWhen", patches: [{ file: "lib-position.mjs", from: "const hit = (p.offWhen || []).find(", to: "const hit = ([]).find(" }], expect: [/^applies: site-checks is OFF for noSite/, /^plan: noSite turns off exactly the six/] },
  { name: "a step is OFF when any part is off by the manager", patches: [{ file: "lib-position.mjs", from: "mine.every((a) => !a.on && a.by === \"manager\")", to: "mine.some((a) => !a.on && a.by === \"manager\")" }], expect: [/^manager: capture-maps stays ON when only one of its parts is off/] },
  { name: "skipWhen is not read", patches: [{ file: "lib-position.mjs", from: "const rule = skipList(s).find((r) => fired.includes(r));", to: "const rule = null;" }], expect: [/^plan: noSite turns off exactly the site steps/, /^plan: notLocal turns off the four local steps whole/] },
  { name: "the manager's ON does not lift a step", patches: [{ file: "lib-position.mjs", from: "if (rule && !forced.length)", to: "if (rule)" }], expect: [/^manager: ON over not-local runs the grid steps/] },
  { name: "a mixed step does not list its halves", patches: [{ file: "lib-position.mjs", from: "halves = mine.filter((a) => !a.on)", to: "halves = mine.filter((a) => false)" }], expect: [/^plan: capture-maps stays ON for noProfile/, /^plan: capture-maps and local stay ON for notLocal/] },
  { name: "the no-profile finding is never written", patches: [{ file: "lib-position.mjs", from: "fired.filter((r) => r === \"profile-none\" || r === \"site-none\")", to: "fired.filter(() => false)" }], expect: [/^plan: noProfile writes the finding/] },
  { name: "a switch with mode auto is accepted", patches: [{ file: "lib-position.mjs", from: "if (s.mode !== \"on\" && s.mode !== \"off\") throw", to: "if (false) throw" }], expect: [/^switches: a row with mode auto is refused/] },
  { name: "a switch for an unknown part is accepted", patches: [{ file: "lib-position.mjs", from: "if (!parts.some((p) => p.id === s.part)) throw", to: "if (false) throw" }], expect: [/^switches: a row with an unknown part is refused/] },
  { name: "two switch rows for one part are accepted", patches: [{ file: "lib-position.mjs", from: "if (seen.has(s.part)) throw new PositionError(\"switch \"", to: "if (false) throw new PositionError(\"switch \"" }], expect: [/^switches: two rows for one part are refused/] },
  { name: "a reason of any length is accepted", patches: [{ file: "lib-position.mjs", from: "s.reason.length > 200", to: "s.reason.length > 2000" }], expect: [/^switches: a reason longer than 200/] },
  { name: "a two-character reason is accepted", patches: [{ file: "lib-position.mjs", from: "s.reason.trim().length < 3", to: "s.reason.trim().length < 1" }], expect: [/^switches: a reason shorter than 3/] },
  { name: "no position says given", patches: [{ file: "lib-position.mjs", from: "position: isObj(position) ? \"given\" : \"not given\"", to: "position: \"given\"" }], expect: [/^plan: no position says not given/] },
  { name: "readPositionFiles does not unwrap { position, answers }", patches: [{ file: "lib-position.mjs", from: "isObj(p.j.position) ? p.j.position : p.j", to: "p.j" }], expect: [/^read: the file position\.mjs writes/] },
  { name: "readPositionFiles ignores switches.json", patches: [{ file: "lib-position.mjs", from: "switches: s.f ? s.j : [],", to: "switches: []," }], expect: [/^read: switches\.json is the raw list/] },
  { name: "readPositionFiles swallows an unreadable file", patches: [{ file: "lib-position.mjs", from: "catch (e) { throw new PositionError(name + \" in \" + pewp + \" cannot be read: \" + (e.code || e.message)); }", to: "catch (e) { return { f: null, j: undefined }; }" }], expect: [/^read: a position\.json that is not JSON/] },
  { name: "readPositionFiles accepts a list as the position", patches: [{ file: "lib-position.mjs", from: "if (p.f && !isObj(p.j)) throw", to: "if (false) throw" }], expect: [/^read: a position\.json that holds a list/] },
  { name: "parity: the migration parser drops the last id", patches: [{ file: "lib-position.mjs", from: "return ids.length ? ids : null;", to: "return ids.length ? ids.slice(0, -1) : null;" }], expect: [/^parity: the ids of the tagged line/, /^parity: the parser reads/] },
  { name: "parity: two tagged lines are accepted (the first wins)", patches: [{ file: "lib-position.mjs", from: "if (lines.length !== 1) return null;", to: "if (lines.length < 1) return null;" }], expect: [/^parity: fails closed/] },
  { name: "parity: a migration with no tagged line reads the first array", patches: [{ file: "lib-position.mjs", from: "const lines = String(sqlText).split(/\\r?\\n/).filter((l) => /--\\s*engine-parts:\\s*$/.test(l));", to: "const lines = String(sqlText).split(/\\r?\\n/).filter((l) => /array\\[/.test(l));" }], expect: [/^parity: fails closed/] },
  { name: "readPositionFiles accepts an object as switches", patches: [{ file: "lib-position.mjs", from: "if (s.f && !Array.isArray(s.j)) throw", to: "if (false) throw" }], expect: [/^read: a switches\.json that is not a list/] },
  { name: "HERE is worked out when the file loads", patches: [{ file: "lib-position.mjs", from: "export function loadParts(file) {", to: "import { fileURLToPath } from \"node:url\";\nconst HERE0 = path.dirname(fileURLToPath(import.meta.url));\nexport function loadParts(file) {" }], expect: [/^POSITION-OF P4: with node/] },
  { name: "positionOf drops the places", patches: [{ file: "lib-position.mjs", from: "if (places.length) position.places = places;", to: "" }], expect: [/^POSITION-OF P3: places keep/] },
  { name: "positionOf throws on a row with no at", patches: [{ file: "lib-position.mjs", from: 'if (!isObj(a) || typeof a.question !== "string"', to: 'if (a?.at.length < 0 || !isObj(a) || typeof a.question !== "string"' }], expect: [/^POSITION-OF P2: a null row/, /^POSITION-OF P1: positionOf on the frozen shape/] },
  { name: "positionOf's country default changes", patches: [{ file: "lib-position.mjs", from: 'v("position.country", "US")', to: 'v("position.country", "UK")' }], expect: [/^POSITION-OF P1: the position is the object spelled out/] },
  { name: "positionOf gives an empty places list for no place row", patches: [{ file: "lib-position.mjs", from: "if (places.length) position.places = places;", to: "position.places = places;" }], expect: [/^POSITION-OF P5: .*A:/, /^POSITION-OF P1: with no place row/] },
  { name: "MB: maps loses its beta key", patches: [], parts: (parts) => parts.map((p) => { if (p.id !== "maps") return p; const { beta, ...rest } = p; return rest; }), expect: [/^MB1:/, /^MB4: a local business/, /^MB5: a local business/, /^MB6: a local business/] },
  { name: "MB: a beta-off part without betaWhy is accepted", patches: [{ file: "lib-position.mjs", from: "if (p.beta === \"off\" && (typeof p.betaWhy", to: "if (false && (typeof p.betaWhy" }], expect: [/^MB3:/] },
  { name: "MB: every beta-off part gets one line (the Reddit line)", patches: [{ file: "lib-position.mjs", from: "return out(false, \"beta\", p.betaWhy, \"rule\");", to: "return out(false, \"beta\", \"Reddit is not in the beta\", \"rule\");" }], expect: [/^MB2:/, /^MB4: a local business/] },
  { name: "MB: the beta key is read before the position rule", patches: [{ file: "lib-position.mjs", from: "  if (hit) return out(false, hit, RULE_TEXT[hit], \"rule\");\n", to: "" }, { file: "lib-position.mjs", from: "  if (p.beta === \"off\") return out(false, \"beta\", p.betaWhy, \"rule\");\n", to: "  if (p.beta === \"off\") return out(false, \"beta\", p.betaWhy, \"rule\");\n  if (hit) return out(false, hit, RULE_TEXT[hit], \"rule\");\n" }], expect: [/^MB8:/] },
  { name: "MB: city-centres moves to a part that stays ON", patches: [], parts: (parts) => parts.map((p) => (p.id === "maps" ? { ...p, steps: p.steps.filter((s) => s !== "city-centres") } : p.id === "demand" ? { ...p, steps: [...p.steps, "city-centres"] } : p)), expect: [/^MB9:/, /^MB4: a local business/, /^MB6:/] },
  { name: "HC: betaSteps is ignored", patches: [{ file: "lib-position.mjs", from: "a.on && a.by !== \"manager\" && isObj(p.betaSteps)", to: "false && isObj(p.betaSteps)" }], expect: [/^HC3:/, /^MB6:/] },
  { name: "HC: a manager ON loses to betaSteps", patches: [{ file: "lib-position.mjs", from: "a.on && a.by !== \"manager\" && isObj(p.betaSteps)", to: "a.on && isObj(p.betaSteps)" }], expect: [/^HC6:/] },
  { name: "HC: a betaSteps entry for a step the part does not hold is accepted", patches: [{ file: "lib-position.mjs", from: "if (!p.steps.includes(id)) throw", to: "if (false) throw" }], expect: [/^HC7:/] },
  { name: "HC: a betaSteps entry with no line is accepted", patches: [{ file: "lib-position.mjs", from: "if (typeof line !== \"string\" || line.trim() === \"\") throw", to: "if (false) throw" }], expect: [/^HC8:/] },
  { name: "HC: a betaSteps that is not a map is accepted", patches: [{ file: "lib-position.mjs", from: "if (!isObj(p.betaSteps)) throw", to: "if (false) throw" }], expect: [/^HC9:/] },
  { name: "HC: part ai loses its betaSteps", patches: [], parts: (parts) => parts.map((p) => { if (p.id !== "ai") return p; const { betaSteps, ...rest } = p; return rest; }), expect: [/^HC1:/, /^HC3:/, /^MB6:/] },
];

if (isMain(import.meta.url) && A.includes("--help")) { console.log("usage: node test-position.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
if (isMain(import.meta.url)) process.exit(await main({ label: "POSITION", scenarios, MUTANTS, scriptsDir, argv: A }));
