// Usage: node test-stations.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of lib-stations.mjs (AB-1): the audit's stations. A station is a block of steps of pipeline.json; the sheet lists ONLY the steps an agent must judge
// (a step the script left BLOCKED, WAITING, PARTIAL, FAILED or SKIPPED), and a station is CLOSED when every step is RUN, skipped by the manifest's own rule,
// or judged and ruled "not gathered" with a ruling that still fits the row. Pure: invented manifests and rows, the real pipeline.json read once (case 11).
// No network, no browser, no model. Mutants: a patch to a copy of the scripts folder must turn the named case red.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const PIPE = path.join(path.resolve(here, ".."), "pipeline.json");

// the nine stations, in order, with the steps of each in file order (the brief of AB-1, spelled out)
const MAP = [
  ["site", "the site itself: reach, snapshot, speed, the checks", "doctor vantage snapshot psi crux google-crawl checker"],
  ["business", "who the business is, what it sells, the seeds", "intake classify approve-business city-centres business-read phrase-worth seeds phrases approve-seeds"],
  ["demand", "what people search for", "demand-bing search-console research-plan approve-cost capture-collect collect-demand collect-serp collect-trends collect-social collect-ads collect-index autocomplete-import phrases-check trends-import web-read web-rivals forums"],
  ["search", "where the site stands in Google and Bing", "index-import research targets-validate approve-targets"],
  ["assistants", "what the AI assistants answer", "ai-prompt ai-lock ai-ask ai-count ai-import"],
  ["local", "the map, the listing, the directories", "local-grid-plan capture-maps collect-maps confirm-profile local-grid-import local-rank-import capture-directories collect-reviews local"],
  ["rivals", "competitors and links", "rivals rivals-check approve-competitors competitors authority authority-anchors authority-classify authority-vet"],
  ["standing", "reviews, social profiles, ads", "reputation-import social-import ads-import"],
  ["report", "the report and the client's copy", "client-profile analysis-judge report-live verify verify-ai actions audit-writer client-copy client-copy-pdf page-plan approve-plan"],
];

async function scenarios(dir) {
  const results = [], check = checker(results);
  let lib;
  try { lib = await import(pathToFileURL(path.join(dir, "lib-stations.mjs")).href + "?" + Math.random()); }
  catch (e) { check("0: lib-stations.mjs loads", false, e.message); return results; }

  // an invented manifest: two stations, four steps, one of them an approval a person signs
  const manifest = { stations: [{ id: "alpha", what: "the first block" }, { id: "beta", what: "the second block" }], steps: [
    { id: "fetch-one", station: "alpha", needsPerson: false }, { id: "fetch-two", station: "alpha", needsPerson: false },
    { id: "count-one", station: "beta", needsPerson: false }, { id: "approve-two", station: "beta", needsPerson: true },
  ] };
  const rowsOf = (over = {}) => manifest.steps.map((s) => ({ id: s.id, state: "RUN", detail: `out/${s.id}.json`, ...(over[s.id] || {}) }));
  const NOW = "2026-11-22T10:00:00.000Z";
  const sheetOf = (rows, rulings = {}, opt = {}) => lib.buildSheet(manifest, rows, rulings, opt);
  const st = (sheet, id) => sheet.stations.find((x) => x.id === id);
  const text = (sheet) => lib.sheetText(sheet);
  const lineOf = (sheet, id) => text(sheet).split("\n").find((l) => l.startsWith(id + " | ")) || "";
  const refused = (fn) => { try { fn(); return null; } catch (e) { return e; } };
  const rule = (rows, rulings, step, why = "the source never answered", by = "agent") => lib.ruleStep(manifest, rows, rulings, { step, why, by, now: NOW });
  const BL = "BLOCKED: no key | unblocks: set the key";

  // 1. every step RUN
  { const s = sheetOf(rowsOf());
    check("1: every step RUN: both stations CLOSED, no step line, the whole sheet ok", s.ok === true && st(s, "alpha").verdict === "CLOSED" && st(s, "beta").verdict === "CLOSED" && st(s, "alpha").open.length === 0 && !/ \| /.test(text(s)), text(s)); }

  // 2. one BLOCKED step: OPEN, the script's own line word for word
  { const s = sheetOf(rowsOf({ "fetch-one": { state: "BLOCKED", detail: BL } }));
    check("2: one BLOCKED step: its station is OPEN (1 to judge, 0 not run), the other CLOSED, the line carries the script's line word for word, the sheet is not ok",
      s.ok === false && st(s, "alpha").verdict === "OPEN" && st(s, "beta").verdict === "CLOSED" && text(s).includes("STATION alpha: OPEN (1 to judge, 0 not run)") && text(s).includes("STATION beta: CLOSED") && lineOf(s, "fetch-one") === `fetch-one | BLOCKED | ${BL} | no ruling`, text(s)); }

  // 3. the same with a ruling
  { const rows = rowsOf({ "fetch-one": { state: "BLOCKED", detail: BL } });
    const rulings = rule(rows, {}, "fetch-one", "the key is not ours to get");
    const s = sheetOf(rows, rulings), rec = rulings["fetch-one"] || {};
    check("3: the same step with a ruling: its station is CLOSED, the why is on the line, and the ruling holds who, when and the row's state and detail",
      s.ok === true && st(s, "alpha").verdict === "CLOSED" && lineOf(s, "fetch-one") === `fetch-one | BLOCKED | ${BL} | not gathered: the key is not ours to get` && rec.ruling === "not gathered" && rec.by === "agent" && rec.at === NOW && rec.state === "BLOCKED" && rec.detail === BL && rec.why === "the key is not ours to get", text(s) + JSON.stringify(rec)); }

  // 4. the row changes after the ruling
  { const rows = rowsOf({ "fetch-one": { state: "BLOCKED", detail: BL } }), rulings = rule(rows, {}, "fetch-one");
    const sd = sheetOf(rowsOf({ "fetch-one": { state: "BLOCKED", detail: "BLOCKED: the key is wrong | unblocks: fix it" } }), rulings);
    const ss = sheetOf(rowsOf({ "fetch-one": { state: "FAILED", detail: BL } }), rulings);
    check("4: the row's detail changes after the ruling: OPEN, 'ruling out of date', counted as to judge", st(sd, "alpha").verdict === "OPEN" && lineOf(sd, "fetch-one").endsWith("| ruling out of date") && text(sd).includes("STATION alpha: OPEN (1 to judge, 0 not run)"), text(sd));
    check("4: the row's state changes after the ruling (same detail): OPEN, 'ruling out of date'", st(ss, "alpha").verdict === "OPEN" && lineOf(ss, "fetch-one").endsWith("| ruling out of date"), text(ss)); }

  // 5. SKIPPED with and without a rule
  { const byRule = sheetOf(rowsOf({ "fetch-one": { state: "SKIPPED", detail: "client has no site", rule: "site-none" } }));
    const byScript = sheetOf(rowsOf({ "fetch-one": { state: "SKIPPED", detail: "SKIPPED: no US egress" } }));
    check("5: SKIPPED with a rule (the manifest's own skip): not listed, CLOSED", st(byRule, "alpha").verdict === "CLOSED" && lineOf(byRule, "fetch-one") === "" && st(byRule, "alpha").open.length === 0 && st(byRule, "alpha").counts.SKIPPED === 1, text(byRule));
    check("5: SKIPPED without a rule (the script's own skip): listed, OPEN, to judge", st(byScript, "alpha").verdict === "OPEN" && lineOf(byScript, "fetch-one") === "fetch-one | SKIPPED | SKIPPED: no US egress | no ruling" && text(byScript).includes("(1 to judge, 0 not run)"), text(byScript)); }
    {
      for (const rl of ["profile-none", "not-local", "manager"]) { const s = sheetOf(rowsOf({ "fetch-one": { state: "SKIPPED", detail: "x", rule: rl } })); check("5: SKIPPED with the rule " + rl + " (every rule id of lib-position.mjs, and the manager's switch) is not listed, CLOSED", st(s, "alpha").verdict === "CLOSED" && lineOf(s, "fetch-one") === "" && st(s, "alpha").open.length === 0, text(s)); }
      check("5: the rules a skipped step can carry that read as not applicable are the three rule ids of lib-position.mjs and manager", JSON.stringify(lib.NOT_APPLICABLE_RULES) === '["site-none","profile-none","not-local","manager"]', JSON.stringify(lib.NOT_APPLICABLE_RULES));
    }

  // 6. NOT RUN
  { const rows = rowsOf({ "fetch-two": { state: "NOT RUN", detail: "not run yet" } });
    const s = sheetOf(rows), e = refused(() => rule(rows, {}, "fetch-two"));
    check("6: a NOT RUN step keeps its station OPEN, counted as not run (not as to judge), and is listed", st(s, "alpha").verdict === "OPEN" && text(s).includes("STATION alpha: OPEN (0 to judge, 1 not run)") && st(s, "alpha").counts["NOT RUN"] === 1 && lineOf(s, "fetch-two") === "fetch-two | NOT RUN | not run yet | no ruling", text(s));
    check("6: a ruling on a NOT RUN step is REFUSED", e && /^REFUSED/.test(e.message) && e.exit === 1, e && e.message); }

  // 7. refusals
  { const rows = rowsOf({ "fetch-one": { state: "BLOCKED", detail: BL }, "count-one": { state: "SKIPPED", detail: "no site", rule: "site-none" }, "approve-two": { state: "WAITING", detail: "needs the owner" } });
    const bad = (fn) => { const e = refused(fn); return e && /^REFUSED/.test(e.message) ? e : null; };
    check("7: a ruling on a RUN step is REFUSED", bad(() => rule(rows, {}, "fetch-two")) !== null, "no refusal");
    check("7: a ruling on a rule-SKIPPED step is REFUSED", bad(() => rule(rows, {}, "count-one")) !== null, "no refusal");
    { const bad = (fn) => { const e = refused(fn); return e && /^REFUSED/.test(e.message) ? e : null; };
      check("7: a ruling on a step skipped by profile-none, not-local or the manager is REFUSED too", ["profile-none", "not-local", "manager"].every((rl) => bad(() => rule(rowsOf({ "count-one": { state: "SKIPPED", detail: "x", rule: rl } }), {}, "count-one")) !== null), "no refusal"); }
    check("7: a ruling on a step with needsPerson true is REFUSED (an approval is signed, never ruled away)", bad(() => rule(rows, {}, "approve-two")) !== null, "no refusal");
    check("7: an empty why is REFUSED", bad(() => rule(rows, {}, "fetch-one", "")) !== null, "no refusal");
    check("7: a blank why (spaces only) is REFUSED", bad(() => rule(rows, {}, "fetch-one", "   ")) !== null, "no refusal");
    check("7: an empty by is REFUSED", bad(() => rule(rows, {}, "fetch-one", "why", "")) !== null, "no refusal");
    const ghost = bad(() => rule(rows, {}, "no-such-step"));
    check("7: a step id the manifest does not have is REFUSED and is a usage fault (exit 2)", ghost !== null && ghost.exit === 2, ghost && ghost.message);
    const was = JSON.stringify({}), after = rule(rows, {}, "fetch-one");
    check("7: a refusal changes nothing and a good ruling returns a new object (the old one is left as it was)", JSON.stringify({}) === was && Object.keys(after).join() === "fetch-one", JSON.stringify(after)); }

  // 8. WAITING, PARTIAL and FAILED are listed and can be ruled
  { for (const [state, detail] of [["WAITING", "needs the owner's browser"], ["PARTIAL", "exit 0: PARTIAL: read 10 of 25"], ["FAILED", "exit 1: boom"]]) {
      const rows = rowsOf({ "fetch-one": { state, detail } }), open = sheetOf(rows), rulings = refused(() => rule(rows, {}, "fetch-one")) ? null : rule(rows, {}, "fetch-one"), closed = rulings ? sheetOf(rows, rulings) : null;
      check(`8: ${state} is listed (OPEN, 1 to judge) and can be ruled (CLOSED)`, st(open, "alpha").verdict === "OPEN" && lineOf(open, "fetch-one") === `fetch-one | ${state} | ${detail} | no ruling` && closed && st(closed, "alpha").verdict === "CLOSED", text(open)); } }

  // 8b. HEAD 2026-12-23 4:02 AM: a PARTIAL step whose manifest entry says partialSettles needs no judge; its line stays on the sheet. BLOCKED with the key is still to judge
  { const m2 = structuredClone(manifest); m2.steps.find((s) => s.id === "fetch-one").partialSettles = true;
    const of = (state, detail) => lib.buildSheet(m2, rowsOf({ "fetch-one": { state, detail } }), {}), s = of("PARTIAL", "exit 0: PARTIAL: read 10 of 25"), b = of("BLOCKED", BL);
    check("8b: PARTIAL with partialSettles: the station is CLOSED with no ruling and the step is still listed; BLOCKED with the same key keeps it OPEN", st(s, "alpha").verdict === "CLOSED" && st(s, "alpha").toJudge === 0 && lineOf(s, "fetch-one") === "fetch-one | PARTIAL | exit 0: PARTIAL: read 10 of 25 | no ruling" && st(b, "alpha").verdict === "OPEN", text(s) + text(b)); }

  // 9. --station
  { const rows = rowsOf({ "fetch-one": { state: "BLOCKED", detail: BL } });
    const one = sheetOf(rows, {}, { station: "beta" }), e = refused(() => sheetOf(rows, {}, { station: "gamma" }));
    check("9: a station id picks that one station only (the other is not in the sheet or its text)", one.stations.length === 1 && one.stations[0].id === "beta" && one.ok === true && !text(one).includes("STATION alpha"), text(one));
    check("9: an unknown station id is refused as a usage fault (exit 2) with the ids listed", e && e.exit === 2 && e.message.includes("gamma") && e.message.includes("alpha") && e.message.includes("beta"), e && e.message); }

  // 10. the text
  { const rows = rowsOf({ "fetch-one": { state: "BLOCKED", detail: BL } }), s = sheetOf(rows), t = text(s);
    check("10: the sheet text holds no id of a RUN step and exactly one verdict line per station", !["fetch-two", "count-one", "approve-two"].some((id) => t.includes(id)) && t.split("\n").filter((l) => /^STATION /.test(l)).length === 2 && t.includes("fetch-one"), t); }

  // 11. the real pipeline.json
  { let m = null; try { m = JSON.parse(fs.readFileSync(PIPE, "utf8")); } catch (e) { /* red below */ }
    const got = m && Array.isArray(m.stations) ? m.stations.map((s) => s.id).join() : "none";
    const want = MAP.map((x) => x[0]).join();
    const stepsOf = (id) => (m ? m.steps.filter((s) => s.station === id).map((s) => s.id).join(" ") : "");
    const bad = MAP.filter(([id, what, steps]) => stepsOf(id) !== steps || !(m && m.stations && m.stations.some((s) => s.id === id && s.what === what)));
    check("11: the real pipeline.json declares the 9 stations in the order of the brief", got === want, got);
    check("11: the 73 steps are mapped exactly (each station holds its steps, in file order, and every step names a station)", m && m.steps.length === 73 && bad.length === 0 && m.steps.every((s) => typeof s.station === "string") && MAP.flatMap((x) => x[2].split(" ")).length === 73, "wrong: " + bad.map((x) => x[0]).join(", ")); }

  // 12. AB-11: the one test of "this ruling counts", exported and used by the sheet and by the runner (tools/omnikom-cli/lib/seo-run.mjs)
  { const rc = (ruling, row, def) => (typeof lib.rulingCounts === "function" ? lib.rulingCounts(ruling, row, def) : "rulingCounts is not exported");
    const defOf = (id) => manifest.steps.find((s) => s.id === id);
    const row = { id: "fetch-one", state: "BLOCKED", detail: BL }, rows = rowsOf({ "fetch-one": row });
    const ruling = rule(rows, {}, "fetch-one")["fetch-one"];
    const hand = { ruling: "not gathered", why: "by hand", by: "agent", at: NOW, state: "WAITING", detail: "needs the owner" };   // what ruleStep never writes: a ruling for an approval
    const apRows = rowsOf({ "approve-two": { state: "WAITING", detail: "needs the owner" } });
    check("12: the exported test says yes to a ruling that fits its row, and the sheet closes the station the same way", rc(ruling, row, defOf("fetch-one")) === true && st(sheetOf(rows, { "fetch-one": ruling }), "alpha").verdict === "CLOSED", String(rc(ruling, row, defOf("fetch-one"))));
    check("12: the exported test says no when the row's detail changed since the ruling (the sheet leaves the station OPEN)", rc(ruling, { ...row, detail: "BLOCKED: the key is wrong | unblocks: fix it" }, defOf("fetch-one")) === false && st(sheetOf(rowsOf({ "fetch-one": { state: "BLOCKED", detail: "BLOCKED: the key is wrong | unblocks: fix it" } }), { "fetch-one": ruling }), "alpha").verdict === "OPEN", String(rc(ruling, { ...row, detail: "x" }, defOf("fetch-one"))));
    check("12: the exported test says no when the row's state changed since the ruling", rc(ruling, { ...row, state: "FAILED" }, defOf("fetch-one")) === false, String(rc(ruling, { ...row, state: "FAILED" }, defOf("fetch-one"))));
    check("12: the exported test says no to a ruling that is not 'not gathered', and to no ruling at all", rc({ ...ruling, ruling: "gathered" }, row, defOf("fetch-one")) === false && rc(undefined, row, defOf("fetch-one")) === false, "");
    check("12: the exported test says no to a hand-written ruling for an approval (needsPerson), and the sheet leaves its station OPEN", rc(hand, apRows.find((r) => r.id === "approve-two"), defOf("approve-two")) === false && st(sheetOf(apRows, { "approve-two": hand }), "beta").verdict === "OPEN", String(rc(hand, { id: "approve-two", state: "WAITING", detail: "needs the owner" }, defOf("approve-two"))));
    check("12: the exported test says no for a row that is not to judge (a RUN step, a step skipped by rule)", rc({ ...ruling, state: "RUN", detail: "out/x.json" }, { id: "x", state: "RUN", detail: "out/x.json" }, defOf("fetch-one")) === false && rc({ ...ruling, state: "SKIPPED", detail: "no site" }, { id: "x", state: "SKIPPED", detail: "no site", rule: "site-none" }, defOf("fetch-one")) === false, ""); }
    { const rc = (ruling, row, def) => lib.rulingCounts(ruling, row, def), defOf = (id) => manifest.steps.find((s) => s.id === id);
      const row = { id: "fetch-one", state: "BLOCKED", detail: BL }, ruling = rule(rowsOf({ "fetch-one": row }), {}, "fetch-one")["fetch-one"];
      check("12: the exported test says no for a step skipped by profile-none, not-local or the manager", ["profile-none", "not-local", "manager"].every((rl) => rc({ ...ruling, state: "SKIPPED", detail: "x" }, { id: "x", state: "SKIPPED", detail: "x", rule: rl }, defOf("fetch-one")) === false), "a rule skip counted"); }

  // 13. RULE-APPROVAL-HOLE: an approval is signed and a step that only waits is judged through what it waits for; neither is ruled away (invented steps and paths; check 13a reads the real pipeline.json)
  { let real = null; try { real = JSON.parse(fs.readFileSync(PIPE, "utf8")); } catch (e) { /* red below */ }
    const APPROVALS = ["approve-business", "approve-seeds", "approve-cost", "approve-competitors", "approve-targets", "approve-plan", "confirm-profile"];
    const rBL = "BLOCKED: waiting for the signature | unblocks: sign it";
    const realRows = (over = {}) => (real ? real.steps.map((s) => ({ id: s.id, state: "RUN", detail: "x", ...(over[s.id] || {}) })) : []);
    const askReal = (id) => { const rows = realRows({ [id]: { state: "BLOCKED", detail: rBL } }); return refused(() => lib.ruleStep(real, rows, {}, { step: id, why: "w", by: "agent", now: NOW })); };
    check("13a: ruleStep refuses each of the 5 approvals of the real manifest as an approval that is signed, never ruled away", real !== null && APPROVALS.every((id) => { const e = askReal(id); return e && /^REFUSED/.test(e.message) && /approval/.test(e.message) && e.exit === 1; }), real === null ? "no manifest" : APPROVALS.map((id) => { const e = askReal(id); return id + ":" + (e ? e.message : "no refusal"); }).join(" | "));
    const hand = { ruling: "not gathered", why: "by hand", by: "agent", at: NOW, state: "BLOCKED", detail: rBL };
    const apDef = real && real.steps.find((s) => s.id === "approve-competitors"), apRow = { id: "approve-competitors", state: "BLOCKED", detail: rBL };
    const apSheet = real ? lib.buildSheet(real, realRows({ "approve-competitors": { state: "BLOCKED", detail: rBL } }), { "approve-competitors": hand }, { station: "rivals" }) : null;
    check("13b: rulingCounts is false for a hand-written ruling on approve-competitors (its manifest needsPerson is false), and buildSheet keeps the station OPEN", Boolean(apDef) && lib.rulingCounts(hand, apRow, apDef) === false && apSheet && apSheet.stations[0].verdict === "OPEN", apSheet ? JSON.stringify(apSheet.stations[0].open) : "no sheet");

    const m2 = { stations: [{ id: "zeta", what: "the invented block" }], steps: ["zq-w", "zq-a", "zq-b", "zq-in", "zq-key", "zq-skip"].map((id) => ({ id, station: "zeta", needsPerson: false })) };
    const rows2 = (over = {}) => m2.steps.map((s) => ({ id: s.id, state: "RUN", detail: "out/" + s.id + ".json", ...(over[s.id] || {}) }));
    const ask2 = (rows, step) => refused(() => lib.ruleStep(m2, rows, {}, { step, why: "w", by: "agent", now: NOW }));
    const def2 = (id) => m2.steps.find((s) => s.id === id);
    const handFor = (row) => ({ ruling: "not gathered", why: "by hand", by: "agent", at: NOW, state: row.state, detail: row.detail });
    const WAIT = "BLOCKED: waits for zq-a (BLOCKED) | unblocks: zq-a reaching RUN";
    const KEY = "BLOCKED: key ZQ_KEY not set | unblocks: set it in the environment";
    const MISS = "BLOCKED: missing input zq/in.json (written by zq-w) | unblocks: zq-w writing it";
    const NOW_ = "BLOCKED: missing input zq/in.json (no step of the manifest writes it) | unblocks: the file being put there";

    { const rows = rows2({ "zq-a": { state: "BLOCKED", detail: KEY }, "zq-b": { state: "BLOCKED", detail: WAIT } }), row = rows.find((r) => r.id === "zq-b"), e = ask2(rows, "zq-b");
      check("13c: ruleStep refuses a 'BLOCKED: waits for' row and names the step it waits for (zq-a)", e && /^REFUSED/.test(e.message) && e.message.includes("zq-a") && /only waits/.test(e.message) && e.exit === 1, e ? e.message : "no refusal");
      check("13d: rulingCounts is false for a hand-written ruling on a waits-for row (with and without stateOf), and the station stays OPEN", lib.rulingCounts(handFor(row), row, def2("zq-b")) === false && lib.rulingCounts(handFor(row), row, def2("zq-b"), () => "BLOCKED") === false && lib.buildSheet(m2, rows, { "zq-a": handFor(rows[1]), "zq-b": handFor(row) }).stations[0].verdict === "OPEN", ""); }

    { const rows = rows2({ "zq-key": { state: "BLOCKED", detail: KEY }, "zq-skip": { state: "SKIPPED", detail: "SKIPPED: no US egress" } });
      const rk = rows.find((r) => r.id === "zq-key"), rs = rows.find((r) => r.id === "zq-skip");
      const ruled = (() => { try { return lib.ruleStep(m2, rows, lib.ruleStep(m2, rows, {}, { step: "zq-key", why: "w", by: "agent", now: NOW }), { step: "zq-skip", why: "w", by: "agent", now: NOW }); } catch (e) { return null; } })();
      check("13e: no over-reach: a 'key not set' row and a SKIPPED row of the step's own script can still be ruled, and both rulings count and close the station", ruled !== null && lib.rulingCounts(ruled["zq-key"], rk, def2("zq-key"), () => "RUN") === true && lib.rulingCounts(ruled["zq-skip"], rs, def2("zq-skip"), () => "RUN") === true && lib.buildSheet(m2, rows, ruled).stations[0].verdict === "CLOSED", ruled === null ? "a ruling was refused" : ""); }

    { const wRow = { state: "BLOCKED", detail: KEY };
      const rowsB = rows2({ "zq-w": wRow, "zq-in": { state: "BLOCKED", detail: MISS } }), rin = rowsB.find((r) => r.id === "zq-in");
      const e = ask2(rowsB, "zq-in"), stB = (id) => (rowsB.find((r) => r.id === id) || { state: "NOT RUN" }).state;
      const sheetB = lib.buildSheet(m2, rowsB, { "zq-w": handFor(rowsB.find((r) => r.id === "zq-w")), "zq-in": handFor(rin) });
      check("13f: a missing-input row whose writer zq-w is BLOCKED: ruleStep refuses it and names zq-w", e && /^REFUSED/.test(e.message) && e.message.includes("zq-w") && /only waits/.test(e.message), e ? e.message : "no refusal");
      check("13g: that row's ruling does not count (with stateOf) and buildSheet keeps the station OPEN", lib.rulingCounts(handFor(rin), rin, def2("zq-in"), stB) === false && sheetB.stations[0].verdict === "OPEN", JSON.stringify(sheetB.stations[0].open.map((o) => o.ruling)));
      const rowsR = rows2({ "zq-in": { state: "BLOCKED", detail: MISS } }), rinR = rowsR.find((r) => r.id === "zq-in"), eR = ask2(rowsR, "zq-in");
      check("13h: the same row with zq-w RUN is rulable, its ruling counts and the station closes", eR === null && lib.rulingCounts(handFor(rinR), rinR, def2("zq-in"), () => "RUN") === true && lib.buildSheet(m2, rowsR, { "zq-in": handFor(rinR) }).stations[0].verdict === "CLOSED", eR ? eR.message : "");
      const rowsN = rows2({ "zq-in": { state: "BLOCKED", detail: NOW_ } }), rinN = rowsN.find((r) => r.id === "zq-in");
      check("13i: a missing input that no manifest step writes is rulable and its ruling counts", ask2(rowsN, "zq-in") === null && lib.rulingCounts(handFor(rinN), rinN, def2("zq-in"), () => "RUN") === true, "");
      const rowsK = rows2({ "zq-w": { state: "SKIPPED", detail: "SKIPPED: no US egress" }, "zq-in": { state: "BLOCKED", detail: MISS } }), rinK = rowsK.find((r) => r.id === "zq-in"), stK = (id) => rowsK.find((r) => r.id === id).state;
      check("13k: T1 a missing-input row whose source is RUN or SKIPPED is rulable (its block is its own) and its ruling counts", ask2(rowsR, "zq-in") === null && ask2(rowsK, "zq-in") === null && lib.rulingCounts(handFor(rinK), rinK, def2("zq-in"), stK) === true, (ask2(rowsK, "zq-in") || {}).message || "");
      const rowsW = rows2({ "zq-w": { state: "WAITING", detail: "needs the owner" }, "zq-in": { state: "BLOCKED", detail: MISS } }), eW = ask2(rowsW, "zq-in");
      check("13l: T2 a source that is WAITING (or BLOCKED, FAILED, NOT RUN) still refuses: judge them instead", eW && /only waits for zq-w: judge them instead/.test(eW.message) && ["BLOCKED", "FAILED", "PARTIAL"].every((st) => { const e2 = ask2(rows2({ "zq-w": { state: st, detail: "x" }, "zq-in": { state: "BLOCKED", detail: MISS } }), "zq-in"); return e2 && /only waits/.test(e2.message); }) && (() => { const e3 = ask2(rows2({ "zq-in": { state: "BLOCKED", detail: MISS } }).filter((r) => r.id !== "zq-w"), "zq-in"); return e3 && /only waits/.test(e3.message); })(), eW ? eW.message : "no refusal");
      check("13j: rulingCounts without stateOf does not count a 'written by' row (fails closed), even when the writer is RUN", lib.rulingCounts(handFor(rinR), rinR, def2("zq-in")) === false, ""); }
  }
  return results;
}

const LS = "lib-stations.mjs";
const MUTANTS = [
  { name: "only the site-none rule skips a step by rule", patches: [{ file: LS, from: 'row.state === "SKIPPED" && Boolean(row.rule)', to: 'row.state === "SKIPPED" && row.rule === "site-none"' }], expect: [/^5: SKIPPED with the rule profile-none/, /^5: SKIPPED with the rule not-local/, /^5: SKIPPED with the rule manager/, /^7: a ruling on a step skipped by profile-none/, /^12: the exported test says no for a step skipped by profile-none/] },
  { name: "the not-applicable rules are the site-none rule only", patches: [{ file: LS, from: '[...RULE_IDS, "manager"]', to: '["site-none"]' }], expect: [/^5: the rules a skipped step can carry/] },
  { name: "a rule-skipped step is treated as to-judge", patches: [{ file: LS, from: 'row.state === "SKIPPED" && Boolean(row.rule)', to: "false" }], expect: [/^5: SKIPPED with a rule/] },
  { name: "a stale ruling still counts", patches: [{ file: LS, from: "ruling.state === row.state && ruling.detail === row.detail", to: "true" }], expect: [/^4: the row's detail changes/, /^4: the row's state changes/] },
  { name: "a NOT RUN step closes its station", patches: [{ file: LS, from: 'kind === "done" ||', to: 'kind === "done" || kind === "not-run" ||' }], expect: [/^6: a NOT RUN step keeps its station OPEN/] },
  { name: "a RUN step is printed", patches: [{ file: LS, from: 'const listed = (row) => kindOf(row) !== "done" && kindOf(row) !== "by-rule";', to: "const listed = () => true;" }], expect: [/^10: the sheet text holds no id of a RUN step/, /^1: every step RUN/] },
  { name: "the needsPerson refusal is removed", patches: [{ file: LS, from: "if (isApproval(def)) throw", to: "if (false) throw" }], expect: [/^7: a ruling on a step with needsPerson true/] },
  { name: "a hand-written ruling for an approval counts", patches: [{ file: LS, from: "!(def && isApproval(def)) && ", to: "" }], expect: [/^12: the exported test says no to a hand-written ruling for an approval/] },
  { name: "the exported test ignores the row's detail", patches: [{ file: LS, from: "ruling.state === row.state && ruling.detail === row.detail", to: "ruling.state === row.state" }], expect: [/^12: the exported test says no when the row's detail changed/, /^4: the row's detail changes/] },
  { name: "an approval is told by needsPerson only, not by its id", patches: [{ file: LS, from: 'def?.needsPerson === true || /^(approve|confirm)-/.test(def?.id ?? "")', to: "def?.needsPerson === true" }], expect: [/^13a: /, /^13b: /] },
  { name: "a waits-for row can be ruled by ruleStep", patches: [{ file: LS, from: "if (waitsOnly(row, stateOf)) throw", to: "if (false) throw" }], expect: [/^13c: /, /^13f: /] },
  { name: "a hand-written ruling on a waits-for row counts", patches: [{ file: LS, from: "&& !waitsOnly(row, stateOf) &&", to: "&&" }], expect: [/^13d: /, /^13g: /] },
  { name: "a missing-input row waits for any writer, RUN or not", patches: [{ file: LS, from: ".filter((id) => !stateOf || ![\"RUN\", \"SKIPPED\"].includes(stateOf(id)))", to: "" }], expect: [/^13h: /] },
  { name: "waitsOnly is always false", patches: [{ file: LS, from: "export const waitsOnly = (row, stateOf) =>", to: "export const waitsOnly = (row, stateOf) => false; const waitsOnlyWas = (row, stateOf) =>" }], expect: [/^13c: /, /^13l: /] },
  { name: "a missing-input row never waits", patches: [{ file: LS, from: "if (!detail.startsWith(MISSING)) return [];", to: "return [];" }], expect: [/^13f: /, /^13g: /] },
  { name: "the blank-why refusal is removed", patches: [{ file: LS, from: 'if (!String(why ?? "").trim()) throw', to: "if (false) throw" }], expect: [/^7: an empty why is REFUSED/, /^7: a blank why/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-stations.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "STATIONS", scenarios, MUTANTS, scriptsDir, argv: A }));
}
