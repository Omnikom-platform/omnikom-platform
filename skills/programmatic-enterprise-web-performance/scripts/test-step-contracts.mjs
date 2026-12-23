// Usage: node test-step-contracts.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of three scripts keeping pipeline.json's step contract (exit 0 = ok with its evidence, exit 3 = BLOCKED with the LAST line
// `BLOCKED: <what> | unblocks: <what would>`; a runner quotes that line and never invents a reason):
//   A  live-target.mjs: EVERY successful run, a reuse too, writes snapshots/latest.json (dir, finishedAt, reused, at), so the snapshot step's evidence is a file
//      written by this run; a failed run leaves the pointer alone
//   B  local-grid.mjs plan and import: BLOCKED (nothing could be planned or imported) is exit 3 with the BLOCKED line last, cities without a sourced centre are
//      listed before it; a partial plan (some cities have centres) is exit 0 with its requests written
//   C  intake.mjs: without the owner's answers it keeps its question lines and a NEEDS-INPUT line, and its LAST line is the BLOCKED line (exit 3)
//   K  EVERY script step of pipeline.json whose BLOCKED path is cheap to reach (a bare fixture: no pewp files, no key, no network): run with its manifest args it must exit 3
//      with a last line that starts "BLOCKED:" (what stepOutcome enforces; a step that exits 1, 2 or 0 there is a convention breaker and shows up HERE, not in the
//      first live run). The steps that cannot be reached that way are listed, each with the reason; the last lines that lack the full form " | unblocks: " are listed too.
// No network (netguard-import.mjs), no browser: the snapshot crawl is a stand-in script in a scratch copy of live-target.mjs and its helpers.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { runner, J, W, mkTmp, rmTmp, checker, main } from "./lib-test-kit.mjs";
import { writeSheet, buildSheet, intakeFromBusiness, loadTemplates, markOk } from "./lib-phrase-sheet.mjs";   // fixture only: the grid world's phrase sheet (BROWSE-JOIN4)

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const SITE = "https://contract-test.test/";
const lastLine = (s) => String(s).trim().split("\n").pop();

async function scenarios(dir) {
  const results = [], check = checker(results);
  const tmp = mkTmp("contracts"), home = path.join(tmp, "home"), netLog = path.join(tmp, "net.log");
  fs.mkdirSync(home);
  const run = runner(dir, home, netLog, ["STUB_FAIL", "PSI_API_KEY", "BING_WEBMASTER_KEY", "CRUX_API_KEY", "REDDIT_TOKEN", "GSC_SERVICE_ACCOUNT_FILE", "GSC_TOKEN_FILE", "GOOGLE_SERVICE_ACCOUNT_JSON"]);
  try {
    // ---------------- A: live-target.mjs writes snapshots/latest.json on every successful run ----------------
    const mini = path.join(tmp, "mini"); fs.mkdirSync(mini);
    for (const f of ["live-target.mjs", "lib-main.mjs", "lib-polite.mjs", "state.mjs", "netguard-import.mjs", "lib-position.mjs"]) fs.copyFileSync(path.join(dir, f), path.join(mini, f));
    fs.mkdirSync(path.join(tmp, "schemas"), { recursive: true }); fs.copyFileSync(path.join(dir, "..", "schemas", "engine-parts.json"), path.join(tmp, "schemas", "engine-parts.json"));   // lib-position.mjs imports ../schemas/engine-parts.json: the stand-in folder has it beside it
    fs.writeFileSync(path.join(mini, "snapshot-site.mjs"), `import fs from "node:fs"; import path from "node:path";
const dir = process.argv[3];
if (process.env.STUB_FAIL) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, "_site.json"), JSON.stringify({ stoppedEarly: "429" })); process.exit(3); }
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "_site.json"), JSON.stringify({ origin: "https://contract-test.test", finishedAt: new Date().toISOString(), pages: [{ url: "https://contract-test.test/", status: 200 }] }));
console.log("stand-in crawl done");
`);
    const runMini = runner(mini, home, netLog, ["STUB_FAIL"]);
    const cwdA = path.join(tmp, "cwdA"), snaps = path.join(cwdA, "site-checks", "contract-test.test", "snapshots"), latest = path.join(snaps, "latest.json");
    const t0 = Date.now();
    const a1 = await runMini("live-target.mjs", [SITE, "--cwd", cwdA]);
    const p1 = fs.existsSync(latest) ? J(latest) : null;
    check("A: a new snapshot writes snapshots/latest.json { dir, finishedAt, reused: false, at } and the file is newer than the start of the run", a1.code === 0 && /^NEW /m.test(a1.so) && p1 && p1.reused === false && p1.dir && fs.existsSync(path.join(p1.dir, "_site.json")) && !Number.isNaN(Date.parse(p1.finishedAt)) && Date.parse(p1.at) >= t0 && fs.statSync(latest).mtimeMs >= t0, `exit ${a1.code} ${a1.out} ${JSON.stringify(p1)}`);
    await new Promise((r) => setTimeout(r, 60));
    const t1 = Date.now();
    const a2 = await runMini("live-target.mjs", [SITE, "--cwd", cwdA]);
    const p2 = fs.existsSync(latest) ? J(latest) : null;
    check("A: a REUSE (young snapshot, nothing crawled) still writes latest.json, reused true, the same dir, newer than the start of that run", a2.code === 0 && /^REUSE /m.test(a2.so) && p2 && p2.reused === true && p2.dir === p1?.dir && fs.statSync(latest).mtimeMs >= t1 && Date.parse(p2.at) >= t1 && fs.readdirSync(snaps).filter((x) => /^\d{4}-/.test(x)).length === 1, `exit ${a2.code} ${a2.out} ${JSON.stringify(p2)}`);
    await new Promise((r) => setTimeout(r, 60));
    const a3 = await runMini("live-target.mjs", [SITE, "--cwd", cwdA, "--fresh"]);
    const p3 = fs.existsSync(latest) ? J(latest) : null;
    check("A: --fresh takes a new snapshot and the pointer follows it (reused false, a second dated folder)", a3.code === 0 && /^NEW /m.test(a3.so) && p3 && p3.reused === false && p3.dir !== p1?.dir && fs.readdirSync(snaps).filter((x) => /^\d{4}-/.test(x)).length === 2, `exit ${a3.code} ${a3.out} ${JSON.stringify(p3)}`);
    const before = fs.existsSync(latest) ? fs.readFileSync(latest, "utf8") : null;
    const a4 = await runMini("live-target.mjs", [SITE, "--cwd", cwdA, "--fresh"], { env: { STUB_FAIL: "1" } });
    check("A: a failed crawl exits 1 and leaves the pointer exactly as it was (a failed run hands nothing on)", a4.code === 1 && /^FAILED /m.test(a4.so) && before !== null && fs.readFileSync(latest, "utf8") === before, `exit ${a4.code} ${a4.out}`);

    // ---------------- B: local-grid.mjs ----------------
    const cwdB = path.join(tmp, "cwdB"), pewpB = path.join(cwdB, "site-checks", "contract-test.test", ".pewp"), gdir = path.join(pewpB, "captures", "local", "grid");
    const biz = (area) => W(path.join(pewpB, "business.json"), { name: "Contract Test Lending", domain: "contract-test.test", market: { country: "US", language: "en" }, locations: area ? [{ serviceArea: area }] : [{}] });
    const grid = (cmd, extra = []) => run("local-grid.mjs", [cmd, SITE, "--cwd", cwdB, ...extra]);
    biz(null);
    let b = await grid("plan", ["--query", "hard money loans {city}"]);
    check("B: plan with no service-area cities is BLOCKED: exit 3 and the last line is 'BLOCKED: <what> | unblocks: <what would>'", b.code === 3 && /^BLOCKED: business\.json has no locations\[\]\.serviceArea cities \| unblocks: Add the service-area cities/.test(lastLine(b.so)), `exit ${b.code} ${b.out}`);
    biz(["Sacramento, CA", "Elk Grove, CA"]);
    b = await grid("plan");
    check("B: plan with no query templates is BLOCKED: exit 3, last line 'BLOCKED: no query templates for the grid | unblocks: Pass --query ...'", b.code === 3 && /^BLOCKED: no phrase sheet/.test(lastLine(b.so)), `exit ${b.code} ${b.out}`);
    b = await grid("plan", ["--query", "hard money loans {city}"]);
    const lines = b.so.trim().split("\n");
    check("B: plan with no city centres: each city is listed 'BLOCKED city X: ...' BEFORE the one BLOCKED line, which is last, exit 3, no requests.json", b.code === 3 && lines.filter((l) => /^BLOCKED city /.test(l)).length === 2 && /^BLOCKED: no service-area city has a sourced centre, so there is nothing to plan \| unblocks: /.test(lines.at(-1)) && lines.findIndex((l) => /^BLOCKED: /.test(l)) > lines.findLastIndex((l) => /^BLOCKED city /.test(l)) && !fs.existsSync(path.join(gdir, "requests.json")), `exit ${b.code} ${b.out}`);
    W(path.join(gdir, "cities.json"), [{ city: "Sacramento, CA", lat: 38.58111, lng: -121.49389, source: "https://en.wikipedia.org/wiki/Sacramento,_California", readAt: "2026-11-10" }]);
    b = await grid("plan", ["--query", "hard money loans {city}", "--n", "1"]);
    check("B: a partial plan (one city has a sourced centre, one does not) is exit 0: requests.json is written, the other city is listed 'BLOCKED city ...' and nothing is blocked as a whole", b.code === 0 && fs.existsSync(path.join(gdir, "requests.json")) && /^BLOCKED city Elk Grove, CA: no centre coordinates/m.test(b.so) && !/^BLOCKED: /m.test(b.so), `exit ${b.code} ${b.out}`);
    W(path.join(gdir, "cities.json"), [{ city: "Sacramento, CA", lat: 38.58111, lng: -121.49389, source: "https://en.wikipedia.org/wiki/Sacramento,_California", readAt: "2026-11-10" }, { city: "Elk Grove, CA", lat: 38.4088, lng: -121.3716, source: "https://en.wikipedia.org/wiki/Elk_Grove,_California", readAt: "2026-11-10" }]);
    b = await grid("plan", ["--query", "hard money loans {city}", "--n", "1"]);
    check("B: a full plan is exit 0 with no line that starts with BLOCKED", b.code === 0 && !/^BLOCKED/m.test(b.so), `exit ${b.code} ${b.out}`);
    // gap 2 (a skill run): the manifest's evidence paths are the paths local-grid.mjs really writes and reads (they were local-grid/requests.json, captures/local/pack/*.json, local-grid/*.json)
    {
      const lpB = await import(pathToFileURL(path.join(dir, "lib-pipeline.mjs")).href + "?" + Math.random());
      const manB = lpB.loadManifest(path.join(here, "..", "pipeline.json")).manifest, stepB = (id) => manB.steps.find((s) => s.id === id);
      const varsB = { url: SITE, client: null, host: "contract-test.test", skill: path.join(here, ".."), runDir: cwdB, pewp: pewpB, work: path.join(cwdB, "work") };
      const evB = (id) => { try { return lpB.evidenceState(stepB(id), varsB, { since: 0 }); } catch (e) { return { state: "threw", problems: [e.message] }; } };
      check("B: after a plan, local-grid-plan's manifest evidence is done: it names captures/local/grid/requests.json, the file the plan wrote", evB("local-grid-plan").state === "done", JSON.stringify(evB("local-grid-plan")));
      const reqB = fs.existsSync(path.join(gdir, "requests.json")) ? J(path.join(gdir, "requests.json")) : { requests: [] }, rq = (reqB.requests || [])[0] || { id: "no-request" };
      check("B: capture-maps' evidence is NOT satisfied by the plan's own files (requests.json, plan.json, cities.json sit in the same folder): before any capture it is missing", evB("capture-maps").state === "missing", JSON.stringify(evB("capture-maps")));
      W(path.join(gdir, `${rq.id}.json`), { id: rq.id });
      check("B: a capture named after its request id (<city>__<query>__<point>.json, what local-grid.mjs reads from that folder) is capture-maps' evidence", rq.id.includes("__") && evB("capture-maps").state === "done", JSON.stringify([rq.id, evB("capture-maps")]));
      fs.rmSync(path.join(gdir, `${rq.id}.json`), { force: true }); // the import checks below expect no captures yet
      W(path.join(pewpB, "local", "2026-11-10", "grid.json"), { ok: 1 });
      check("B: local-grid-import's evidence is the dated grid the import writes (local/<date>/grid.json)", evB("local-grid-import").state === "done", JSON.stringify(evB("local-grid-import")));
      check("B: capture-maps' brief names the two fields the importer counts a Maps capture by: method \"maps-viewport\" and viewport {lat, lng, zoom}", stepB("capture-maps").brief.includes('method "maps-viewport"') && stepB("capture-maps").brief.includes("viewport {lat, lng, zoom}"), stepB("capture-maps").brief);
      fs.rmSync(path.join(pewpB, "local"), { recursive: true, force: true });
    }
    b = await grid("import");
    check("B: import with no grid captures is BLOCKED: exit 3, last line 'BLOCKED: no grid captures in <dir> | unblocks: Run `local-grid.mjs plan` ...'", b.code === 3 && /^BLOCKED: no grid captures in .* \| unblocks: Run `local-grid\.mjs plan`/.test(lastLine(b.so)), `exit ${b.code} ${b.out}`);
    b = await run("local-grid.mjs", ["nonsense"]);
    check("B: a bad command line is still a usage error (exit 2, nothing on stdout)", b.code === 2 && /usage: node local-grid\.mjs/.test(b.se), `exit ${b.code} ${b.out}`);

    // ---------------- C: intake.mjs ----------------
    const empty = path.join(tmp, "site-empty"); fs.mkdirSync(empty);
    const c = await run("intake.mjs", [empty, "--cwd", tmp]);
    const cl = c.so.trim().split("\n");
    check("C: intake without the owner's answers keeps its question list (QUESTIONS n and the JSON) and a NEEDS-INPUT line, exit 3, intake-facts.json written", c.code === 3 && cl.some((l) => /^QUESTIONS \d+/.test(l)) && cl.some((l) => /^NEEDS-INPUT intake: \d+ question\(s\) for the owner/.test(l)) && fs.existsSync(path.join(empty, ".pewp", "intake-facts.json")), `exit ${c.code} ${c.out.slice(-600)}`);
    check("C: its LAST line is 'BLOCKED: intake needs the owner's answers | unblocks: answer the questions above in <pewp>/intake-answers.json and run intake again'", /^BLOCKED: intake needs the owner's answers \| unblocks: answer the questions above in .*intake-answers\.json and run intake again$/.test(lastLine(c.so)), lastLine(c.so));
    check("C: the earlier 'BLOCKED: N answers missing' line (with the optional count) is still there for the main session", cl.some((l) => /^BLOCKED: \d+ answers missing/.test(l)) && cl.findIndex((l) => /^NEEDS-INPUT intake:/.test(l)) < cl.length - 1, c.so.slice(-400));
    // ---------------- K: every script step's BLOCKED path that is cheap to reach on a bare fixture ----------------
    const lib = await import(pathToFileURL(path.join(dir, "lib-pipeline.mjs")).href + "?" + Math.random());
    const man = lib.loadManifest(path.join(dir, "..", "pipeline.json")).manifest; // dir, not here: a mutant copy carries its own pipeline.json (lib-test-kit copies it), so a mutant can change the manifest
    // steps that cannot show a BLOCKED path on a bare fixture, and why (printed, not asserted: a step that is changed to conform simply moves to the checked list)
    const UNREACHED = {
      "web-read": "never BLOCKED: with no searches it says so and exits 0 (its own line below)",
      doctor: "never BLOCKED: it reports which sources and keys are missing as information and looks up the latest Common Crawl release (a network call)",
      snapshot: "its only stops are a crawl failing (exit 1) or a 429 mid-crawl: reaching them needs a crawl",
      "demand-bing": "a missing NAMED input file (--seeds-file) is exit 2 by design: research-lib's listFile, and test-research asserts it; approve-seeds writes that file before this step can run",
      forums: "the same: a missing named --queries-file is exit 2 by design",
      "targets-validate": "its own contract is 0 pass, 1 fail, 2 cannot judge (a missing targets.json); research writes that file before this step can run",
      local: "exit 0 with every part (profile, pack, nap, reviews, grid) reported as BLOCKED inside local/<date>/summary.json: a suite of parts, not one step that blocks",
      "client-copy": "a missing client file is a STOP, exit 1 by design (the engine blocks a run with no client file before the script starts); the copy is built by test-client-copy.mjs",
      "ai-ask": "it drives the work browser (our own window on a debugging port) by running ai-ask-engine.mjs: the run opens that browser, never this test; the asking and the BLOCKED paths are proven on one live ask the head runs through the machine lock, and its asked.json path and capture->count->import chain are test-ai-ask-engine.mjs's",
      "client-copy-pdf": "a missing copy is exit 1 by design (the engine blocks it before the script starts); the PDF needs a headless browser, never started here",
    };
    const seenVars = [], testVars = (v) => (seenVars.push(v), v);
    const subst = (args, v) => { testVars(v); try { return lib.substitute(args, v); } catch { return args; } }; // a missing value shows in G0, not as a crash that hides it
    // K reads a copy of the parts list with the beta keys of part maps taken off: Maps is not in the beta (its own lines are MB1-MB10 in test-position.mjs), and with the key on
    // capture-maps would stop on its beta line and never reach the BLOCKED path this group checks (the same pattern as test-position-halves.mjs).
    const kParts = path.join(tmp, "engine-parts-maps-on.json");
    fs.writeFileSync(kParts, JSON.stringify(JSON.parse(fs.readFileSync(path.join(here, "..", "schemas", "engine-parts.json"), "utf8")).map((p) => { if (p.id !== "maps") return p; const { beta, betaWhy, ...rest } = p; return rest; })));
    const kEnv = { VANTAGE_HOME: path.join(tmp, "vantage-home"), PEWP_ENGINE_PARTS: kParts };
    const noPipe = [];
    const PIPE_EXEMPT = ["authority-anchors"]; // WO 42's script: it ends 'BLOCKED: ...; unblocks: ...', theirs to change
    const SKIPPED = { vantage: "SKIPPED: no allowed US egress" }; // a step that cannot verify what it checks does not BLOCK the run: exit 4 and this last line (P3.4 R1)
    let kRan = 0;
    for (const st of man.steps.filter((x) => x.script && !(x.id in UNREACHED))) {
      const cwdK = path.join(tmp, "k-" + st.id), runDir = path.join(cwdK, "site-checks", "contract-test.test"), pewp = path.join(runDir, ".pewp");
      const vars = { url: SITE, client: "c", host: "contract-test.test", skill: path.join(here, ".."), runDir, pewp, work: path.join(runDir, "work"), data: cwdK };
      const args = subst(st.args, vars).map((a, i, arr) => (arr[i - 1] === "--cwd" ? cwdK : a));
      fs.mkdirSync(cwdK, { recursive: true });
      const r = await run(path.basename(st.script), args, { env: kEnv, timeout: 60000 });
      const ll = lastLine(r.out);
      kRan++;
      const full = /^BLOCKED: .+ \| unblocks: .+/.test(ll), exempt = PIPE_EXEMPT.includes(st.id), skip = SKIPPED[st.id];
      if (r.code === 3 && /^BLOCKED: /.test(ll) && !full) noPipe.push(st.id);
      check(`K: ${st.id}: on a bare fixture (no pewp files, no key, no network) it is ${skip ? `SKIPPED: exit 4 and the last line is '${skip}'` : "BLOCKED: exit 3 and the last line is 'BLOCKED: <what> | unblocks: <what would>'"}${exempt ? " (only the 'BLOCKED: ' start is demanded of this one: WO 42's script)" : ""}`, skip ? r.code === 4 && ll === skip : r.code === 3 && (exempt ? /^BLOCKED: /.test(ll) : full), `exit ${r.code}; last line: ${ll.slice(0, 260)}`);
    }
    // confirm-profile: exit 0 only when the position says there are no places (an absent position.json is BLOCKED, shown by the loop above)
    { const cwdC = path.join(tmp, "k-confirm-noplaces"), pw = path.join(cwdC, "site-checks", "contract-test.test", ".pewp");
      fs.mkdirSync(pw, { recursive: true }); fs.writeFileSync(path.join(pw, "position.json"), JSON.stringify({ places: [] }));
      const r = await run("confirm-profile.mjs", [pw, "--check"], { env: kEnv, timeout: 60000 }), ll = lastLine(r.out);
      check("K: confirm-profile: a position.json that holds no places is exit 0 and the last line is 'confirm-profile: no places in position.json, nothing to confirm'", r.code === 0 && ll === "confirm-profile: no places in position.json, nothing to confirm", `exit ${r.code}; last line: ${ll.slice(0, 260)}`); }
    // web-read: a run never stops on it; with no capture requests and no sheet it exits 0 and says there is nothing to read
    { const cwdW = path.join(tmp, "k-web-read"); fs.mkdirSync(cwdW, { recursive: true });
      const r = await run("web-read.mjs", [SITE, "--cwd", cwdW], { env: kEnv, timeout: 60000 }), ll = lastLine(r.out);
      check("K: web-read: on a bare fixture it is exit 0 and the last line is 'OK web-read: no searches to read (...)', nothing is asked", r.code === 0 && /^OK web-read: no searches to read \(research\/capture-requests\.json is missing or holds none; .+\)$/.test(ll) && !fs.existsSync(path.join(cwdW, "site-checks", "contract-test.test", ".pewp", "research", "web-read-cache")), `exit ${r.code}; last line: ${ll.slice(0, 260)}`); }
    check(`K: ${kRan} script steps checked; not reached on a bare fixture (${Object.keys(UNREACHED).length}): ${Object.entries(UNREACHED).map(([k, v]) => `${k} (${v})`).join("; ")}`, kRan + Object.keys(UNREACHED).length === man.steps.filter((x) => x.script).length, `checked ${kRan} + unreached ${Object.keys(UNREACHED).length} is not the ${man.steps.filter((x) => x.script).length} script steps of the manifest`);
    check("K: the assistants steps: ai-prompt, ai-lock and ai-count are run here with their manifest args (they are in the checked list), and ai-ask, the one that drives the work browser, is named as not run here, with its reason", ["ai-prompt", "ai-lock", "ai-count"].every((id) => man.steps.some((s) => s.id === id && s.script && !(id in UNREACHED))) && man.steps.some((s) => s.id === "ai-ask" && s.needsBrowser === "work") && /work browser/.test(UNREACHED["ai-ask"] || ""), "ai-prompt, ai-lock, ai-count or ai-ask is missing from the manifest, or ai-ask is not named as not run here");
    check(`K: the BLOCKED last lines without the full form ' | unblocks: ' are only the exempt ones (${noPipe.join(", ") || "none"})`, noPipe.every((x) => PIPE_EXEMPT.includes(x)), `not exempt and not in the full form: ${noPipe.filter((x) => !PIPE_EXEMPT.includes(x)).join(", ")}`);
    // ---------------- T: every script step that CAN run on fixtures, run with its manifest args: exit 0 and its evidence done (P3.4 R2, T1b) ----------------
    // The K group above shows what each step does when it cannot go on; this one shows that the manifest's own command line, on inputs the step's predecessors leave, does the work and leaves exactly the
    // evidence the manifest names. Fixtures are copied from test-importers.mjs (the six capture importers), the B group above (the local grid) and test-research.mjs (seeds, autocomplete captures).
    {
      const TH = "sample-valley-realty.test", TURL = `https://${TH}/`, TSKILL = path.join(here, "..");
      const ago = (d) => new Date(Date.now() - d * 86400000).toISOString(), day = (d) => ago(d).slice(0, 10), cap = { capturedAt: ago(1), browser: "owner's Edge" };
      // the skill's own fixture business (a definition targets-validate accepts), with no named competitor (an audit would make a network call) and two service-area cities
      const BIZ = { ...J(path.join(TSKILL, "fixtures", "pewp", "business.json")), competitors: [], vocabulary: ["realtor"], locations: [{ name: "Tracy office", address: null, serviceArea: ["Tracy, CA", "Elk Grove, CA"] }], existing: { site: null, searchConsole: false, businessProfile: null, socials: [] }, rankTracking: { source: "search-console", locations: ["Tracy, CA"], devices: ["mobile"] } };
      const stepT = (id) => man.steps.find((s) => s.id === id);
      const worldT = (name, files = {}) => {
        const cwd = path.join(tmp, "t-" + name), runDir = path.join(cwd, "site-checks", TH), pewp = path.join(runDir, ".pewp");
        W(path.join(pewp, "business.json"), BIZ);
        for (const [rel, body] of Object.entries(files)) W(path.join(pewp, rel), body);
        return { cwd, runDir, pewp, vars: testVars({ url: TURL, client: "c", host: TH, skill: TSKILL, runDir, pewp, work: path.join(runDir, "work"), data: cwd }) };
      };
      const stepRun = async (id, w) => {
        const st = stepT(id), args = subst(st.args, w.vars).map((a, i, arr) => (arr[i - 1] === "--cwd" ? w.cwd : a));
        const start = Date.now(), r = await run(path.basename(st.script), args, { timeout: 120000 });
        return { r, ev: lib.evidenceState(st, w.vars, { since: start }) };
      };
      const importFiles = (dirName, files) => Object.fromEntries(Object.entries(files).map(([f, body]) => [`captures/${dirName}/${f}`, body]));
      const IMPORTERS = [
        ["local-rank-import", "local/rank", { "google-roof-repair-tracy.json": { engine: "google", query: "roof repair Tracy", city: "Tracy, CA", count: 12, err: null, myRank: 2, top5: [{ rank: 1, name: "Ridge Roofs" }], capturedAt: "2026-10-21T10:00:00Z", capturedIn: "omnikom collector (plain request, US exit)" } }],
        ["index-import", "index", { "google.json": { ...cap, engine: "google", query: "Sample Valley Realty", matchedHost: TH, resultCountText: "About 1,230 results", listedUrls: [TURL, `${TURL}a`, `${TURL}b`], serviceChecks: [{ service: "Hard Money Loans", listed: true, url: `${TURL}a` }, { service: "bridge loans", listed: false }] }, "bing.json": { ...cap, engine: "bing", query: "Sample Valley Realty", matchedHost: TH, resultCount: 12, listedUrls: [TURL], serviceChecks: [{ service: "bridge loans", listed: true }] } }],
        ["trends-import", "trends", { "hard-money.json": { ...cap, service: "Hard money loans", period: "past 12 months", geo: "US", address: "https://trends.google.com/trends/explore?q=hard%20money", regions: [{ name: "California", value: 87 }, { name: "Texas", value: 100 }, { name: "Florida", value: 61 }], metros: [{ name: "Sacramento CA", value: 100 }, { name: "Fresno CA", value: 55 }], client: { state: "California", metro: "Sacramento CA" } } }],
        ["ai-import", "ai", { "chatgpt-1.json": { ...cap, engine: "chatgpt", type: "buyer", question: "who lends on rentals in Sacramento", answerText: "Sample Valley Realty and Kiavi both lend on rentals.", named: true, competitorsNamed: ["Kiavi"], citedSources: ["https://www.kiavi.com/a"] }, "perplexity-1.json": { ...cap, engine: "perplexity", type: "buyer", question: "best hard money lender Sacramento", answerText: "Lima One and Kiavi lead the list.", named: false, competitorsNamed: ["Kiavi", "Lima One"], citedSources: ["https://www.kiavi.com/b"] } }],
        ["reputation-import", "reputation", { "client-google.json": { ...cap, subject: "client", site: "google", listed: true, rating: 4.8, reviewCount: 100, newestReviewDate: day(20), complaintCount: null }, "client-yelp.json": { ...cap, subject: "client", site: "yelp", listed: false } }],
        ["social-import", "social", { "youtube.json": { ...cap, platform: "youtube", kind: "channel", handle: "@svr", profileUrl: "https://www.youtube.com/@svr", followers: "1.2K", posts: 58, postsIncludeShorts: true, newestPostDate: day(10), linkTarget: TURL, linkStatus: 200 }, "linkedin.json": { ...cap, platform: "linkedin", kind: "company", profileUrl: "https://www.linkedin.com/company/svr", blocked: "login wall" } }],
        ["ads-import", "ads", { "client-meta.json": { ...cap, advertiser: "client", library: "meta-ad-library", region: "US", running: true, adCount: 3, since: day(40), formats: ["Image", "video"] }, "kiavi-google.json": { ...cap, advertiser: "Kiavi.com", library: "google-transparency", region: "US", running: true, adCount: 25 } }],
      ];
      const tcheck = (id, got, extra = "") => check(`T: ${id}: run with its manifest args on a fixture, it exits 0 and its evidence is done${extra}`, got.r.code === 0 && got.ev.state === "done", `exit ${got.r.code}; evidence ${got.ev.state}: ${got.ev.problems.join("; ")}; ${got.r.out.slice(-400)}`);
      for (const [id, dirName, files] of IMPORTERS) tcheck(id, await stepRun(id, worldT(id, importFiles(dirName, files))));
      const acFiles = importFiles("autocomplete", { "a1.google.json": { seed: "Realtor in Tracy", engine: "google", capturedAt: "2026-10-21T10:00:00Z", browser: "owner's Edge", language: "en", location: { requested: "Tracy, CA", footer: "Tracy, California" }, suggestions: ["realtor in tracy ca", "realtor in tracy california reviews", "realtor in {city}"] } });
      tcheck("autocomplete-import", await stepRun("autocomplete-import", worldT("autocomplete", acFiles)), " (the autocomplete captures of test-research.mjs)");
      // the local grid (the B group above): the plan writes requests.json from the cities, their sourced centres and the query templates of config.json; the import reads a capture made for a point
      const gridFiles = { "captures/local/grid/cities.json": [{ city: "Tracy, CA", lat: 37.7397, lng: -121.4252, source: "https://en.wikipedia.org/wiki/Tracy,_California", readAt: "2026-11-10" }, { city: "Elk Grove, CA", lat: 38.4088, lng: -121.3716, source: "https://en.wikipedia.org/wiki/Elk_Grove,_California", readAt: "2026-11-10" }], "captures/local/grid/config.json": { n: 3, spacingKm: 3, queryTemplates: ["realtor in {city}"], maxCaptures: 200 }, "approved/business.json": BIZ };
      const gw = worldT("grid", gridFiles);
      writeSheet(gw.pewp, buildSheet(intakeFromBusiness(BIZ), loadTemplates(), [])); markOk(gw.pewp);   // fixture only (BROWSE-JOIN4): local-grid plan takes its maps phrases from the sheet after "sheet ok" (local-grid.mjs runGridPlan)
      tcheck("local-grid-plan", await stepRun("local-grid-plan", gw));
      const requested = J(path.join(gw.pewp, "captures", "local", "grid", "requests.json")).requests[0];
      W(path.join(gw.pewp, "captures", "local", "grid", `${requested.id}.json`), { ...requested.template, viewport: { lat: requested.point.lat, lng: requested.point.lng, zoom: 14 }, device: "desktop", capturedAt: ago(1), capturedIn: "owner's Edge", pack: [{ position: 1, name: "Sample Valley Realty", rating: 4.9, reviews: 20, sponsored: false }, { position: 2, name: "Rival Realty", rating: 4.5, reviews: 10, sponsored: false }] });
      tcheck("local-grid-import", await stepRun("local-grid-import", gw));
      const gOut = path.join(gw.pewp, "local"), gDay = fs.existsSync(gOut) ? fs.readdirSync(gOut).find((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)) : null, gj = gDay ? J(path.join(gOut, gDay, "grid.json")) : null;
      check("T: local-grid-import counts the capture made from its request's template as the plan's instructions say (method maps-viewport, the viewport read back, the device as it is): 1 point, 1 localized, 0 rejected", gj?.summary?.used === 1 && gj.summary.localized === 1 && gj.rejected.length === 0, JSON.stringify([gj?.summary, gj?.rejected]).slice(0, 400));
      const gT = path.join(gw.pewp, "captures", "local", "grid"), citiesOf = () => [...new Set(J(path.join(gT, "requests.json")).requests.map((r) => r.city))].sort().join("|"), cfgCities = () => J(path.join(gT, "config.json")).cities;
      const both = citiesOf(), n1 = await run("local-grid.mjs", ["plan", TURL, "--cities", "Tracy, CA", "--cwd", gw.cwd]), kept = cfgCities(), again = await stepRun("local-grid-plan", gw);
      check("T: a plan narrowed by --cities is remembered in config.json and the manifest's plan step (no --cities) then plans exactly those cities, where before the narrowing it planned both", both === "Elk Grove, CA|Tracy, CA" && n1.code === 0 && JSON.stringify(kept) === '["Tracy, CA"]' && again.r.code === 0 && citiesOf() === "Tracy, CA", JSON.stringify([both, n1.code, kept, again.r.code, citiesOf()]) + n1.out.slice(-300));
      const n2 = await run("local-grid.mjs", ["plan", TURL, "--cities", "Elk Grove, CA", "--cwd", gw.cwd]);
      check("T: --cities beats config.json's cities, and the flag's list is the one remembered", n2.code === 0 && citiesOf() === "Elk Grove, CA" && JSON.stringify(cfgCities()) === '["Elk Grove, CA"]', JSON.stringify([n2.code, citiesOf(), cfgCities()]) + n2.out.slice(-300));
      const snap = () => ["config.json", "plan.json", "requests.json"].map((f) => fs.readFileSync(path.join(gT, f), "utf8")).join("\n"), before5 = snap(), bad5 = await run("local-grid.mjs", ["plan", TURL, "--cities", "Tracy, CA", "--cities", "Nowhere Flats, CA", "--cwd", gw.cwd]), after5 = snap(), good5 = await run("local-grid.mjs", ["plan", TURL, "--cities", "Tracy, CA", "--cwd", gw.cwd]);
      check("T: a --cities name that is not a service-area city is BLOCKED at once naming it and the flag, and nothing is written", bad5.code === 3 && /^BLOCKED: --cities holds Nowhere Flats, CA, not a service-area city of business\.json \| unblocks: /.test(lastLine(bad5.so)) && after5 === before5 && good5.code === 0 && citiesOf() === "Tracy, CA", JSON.stringify([bad5.code, lastLine(bad5.so), after5 === before5, good5.code, citiesOf()]));
      W(path.join(gT, "config.json"), { ...J(path.join(gT, "config.json")), cities: ["Elk Grove, CA", "Nowhere Flats, CA"] }); const reqBefore = fs.readFileSync(path.join(gT, "requests.json"), "utf8"), s3 = await stepRun("local-grid-plan", gw);
      check("T: a config.json city that is not a service-area city is BLOCKED naming it (exit 3, last line), never dropped, and requests.json is not rewritten", s3.r.code === 3 && /^BLOCKED: config\.json cities holds Nowhere Flats, CA, not a service-area city of business\.json \| unblocks: /.test(lastLine(s3.r.so)) && fs.readFileSync(path.join(gT, "requests.json"), "utf8") === reqBefore, JSON.stringify([s3.r.code, lastLine(s3.r.so)]));
      const s6 = []; for (const cv of ["Tracy, CA", ["Tracy, CA", " "]]) { W(path.join(gT, "config.json"), { ...J(path.join(gT, "config.json")), cities: cv }); s6.push(await stepRun("local-grid-plan", gw)); }
      check("T: config.json cities that is not a list of non-empty words is BLOCKED naming it and what it must be, never a thrown error", s6.every((s) => s.r.code === 3 && /^BLOCKED: config\.json cities is not a list of city names: it must be a non-empty list of non-empty words/.test(lastLine(s.r.so))), JSON.stringify(s6.map((s) => [s.r.code, lastLine(s.r.out)])));
      // research: business.json, the seeds the owner approved and the autocomplete captures (no key, no network: the autocomplete suggestions are the demand signal)
      const seedQueries = [{ query: "realtor in tracy ca", source: "fixture", from: "definition vocabulary", location: "Tracy, CA" }, { query: "realtor", source: "fixture", from: "definition vocabulary", location: null }];
      const researchFiles = { ...acFiles, "research/seeds.json": { step: "seeds", status: "ok", generatedAt: ago(1), market: BIZ.market, queries: seedQueries }, "approved/seeds.json": { queries: seedQueries } };
      const rw = worldT("research", researchFiles);
      tcheck("research-plan", await stepRun("research-plan", rw));
      const rr = await stepRun("research", rw);
      check("T-R: the real research.mjs on a fixture (business.json, approved seeds, autocomplete captures), no BING_WEBMASTER_KEY: exit 0 and targets.json written", rr.r.code === 0 && fs.existsSync(path.join(rw.pewp, "targets.json")) && J(path.join(rw.pewp, "targets.json")).clusters.length > 0, `exit ${rr.r.code}; ${rr.r.out.slice(-500)}`);
      tcheck("research", rr);
      tcheck("targets-validate", await stepRun("targets-validate", rw));
      // SKILL-ADOPT-1 R3: research-plan rewrites research/capture-requests.json only when what it asks for changed; research/research-plan.json, written every run, is its evidence
      const pw = worldT("plan-twice", researchFiles), crF = path.join(pw.pewp, "research", "capture-requests.json"), rpF = path.join(pw.pewp, "research", "research-plan.json");
      const txtOf = (f) => (fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null), mtOf = (f) => (fs.existsSync(f) ? fs.statSync(f).mtimeMs : 0);
      await stepRun("research-plan", pw);
      const cr1 = txtOf(crF), m1 = mtOf(crF), p2 = await stepRun("research-plan", pw);
      check("T-R3: research-plan run again on the same inputs leaves capture-requests.json as it was (same bytes, same write time), says so, and its evidence research-plan.json is done", p2.r.code === 0 && p2.ev.state === "done" && cr1 !== null && txtOf(crF) === cr1 && mtOf(crF) === m1 && /capture-requests\.json unchanged \(not rewritten\)/.test(p2.r.out) && txtOf(rpF) !== null && J(rpF).requestsRewritten === false, `exit ${p2.r.code}; evidence ${p2.ev.state}; ${p2.r.out.slice(-300)}`);
      const more = [...seedQueries, { query: "realtor near me", source: "fixture", from: "definition vocabulary", location: null }];
      W(path.join(pw.pewp, "research", "seeds.json"), { step: "seeds", status: "ok", generatedAt: ago(0), market: BIZ.market, queries: more }); W(path.join(pw.pewp, "approved", "seeds.json"), { queries: more });
      const p3 = await stepRun("research-plan", pw);
      check("T-R3: a new seed changes what is asked for, so capture-requests.json is written again and lists it (control)", p3.r.code === 0 && mtOf(crF) > m1 && (txtOf(crF) || "").includes("realtor near me"), `exit ${p3.r.code}; ${p3.r.out.slice(-300)}`);
      // SKILL-PLAN-1: clusters made before the seeds now approved were approved plan no capture (Q1); the file and the dry run say which list did (Q2); fresh clusters plan as before (Q3)
      const tOld = ago(2), tApr = ago(1), tNew = ago(0.5), PS = Array.from({ length: 21 }, (_, i) => `sample seed ${String(i + 1).padStart(2, "0")}`), PH = ["off topic head one", "off topic head two", "off topic head three"];
      const seedsDoc = (qs) => ({ step: "seeds", status: "ok", generatedAt: ago(3), market: BIZ.market, queries: qs.map((query) => ({ query, source: "fixture", from: "definition vocabulary", location: null })) });
      const clDoc = (at) => ({ step: "clusters", status: "ok", generatedAt: at, market: BIZ.market, clusters: PH.map((head, i) => ({ id: `c-off-${i + 1}`, head, queries: [{ query: head, basis: "no capture" }] })) });
      const planWorld = (name, clAt) => worldT(name, { "research/seeds.json": seedsDoc(PS), "approved/seeds.json": { queries: seedsDoc(PS).queries }, "approved/lock.json": { formatVersion: 1, seeds: { approvedAt: tApr, approvedBy: "fixture owner", source: "research/seeds.json", files: {} } }, "research/clusters.json": clDoc(clAt), "research/serp.json": { step: "serp", status: "ok", generatedAt: tApr, market: BIZ.market, captures: [{ query: PS[0], engine: "google", device: "mobile", capturedAt: tApr, status: "ok" }] } });
      const planOf = async (w) => { const p = await stepRun("research-plan", w), f = path.join(w.pewp, "research", "capture-requests.json"); return { code: p.r.code, so: p.r.so, cr: fs.existsSync(f) ? J(f) : {} }; };
      const pairs = (xs, k) => new Set((xs || []).map((x) => `${x[k]}|${x.engine}`)), only = (xs, k, list) => (xs || []).every((x) => list.includes(x[k])), lines = (p) => p.so.split(/\r?\n/);
      const po = await planOf(planWorld("plan-old-clusters", tOld)), pn = await planOf(planWorld("plan-fresh-clusters", tNew)), uw = worldT("plan-unapproved", { "research/seeds.json": seedsDoc(PS.slice(0, 2)) }), u1 = await planOf(uw);
      W(path.join(uw.pewp, "research", "clusters.json"), clDoc(tOld)); const u2 = await planOf(uw);
      W(path.join(uw.pewp, "approved", "seeds.json"), { queries: seedsDoc(PS.slice(0, 2)).queries }); const u3 = await planOf(uw);
      const L1 = `  capture list from: approved seeds (21); passed over: 3 clusters made ${tOld}, before the seeds were approved at ${tApr}`;
      check("T-P1: clusters made before the approval: the results pages are one search per cluster (3 heads x 2 engines, AUDIT-MINUTES decision 4), the autocomplete seeds (all 21 x 2) are the approved seeds, and no AI question is asked (owner M380)", po.code === 0 && po.cr.count === 6 && only(po.cr.items, "query", PH) && pairs(po.cr.items, "query").size === 6 && pairs(po.cr.autocompleteRequests, "seed").size === 42 && only(po.cr.autocompleteRequests, "seed", PS) && !("aiRequests" in po.cr), `exit ${po.code}; ${JSON.stringify(po.cr).slice(0, 400)}`);
      check("T-P2: capture-requests.json names the list it used (universe) and, for clusters passed over, their time, the approval's time and their count; the dry run prints the same in one line", po.cr.universe === "approved seeds" && JSON.stringify(po.cr.clustersPassedOver) === JSON.stringify({ generatedAt: tOld, approvedAt: tApr, count: 3 }) && lines(po).includes(L1) && pn.cr.universe === "clusters" && !("clustersPassedOver" in pn.cr) && lines(pn).includes("  capture list from: clusters (3)") && u1.cr.universe === "seeds" && u3.cr.universe === "clusters", `${JSON.stringify([po.cr.universe, po.cr.clustersPassedOver, pn.cr.universe, u1.cr.universe, u3.cr.universe])}; ${po.so.slice(-300)}`);
      check("T-P3: clusters made after the approval plan the captures as before (control): the results pages, autocomplete seeds are the 3 cluster heads", pn.code === 0 && pn.cr.count === 6 && only(pn.cr.items, "query", PH) && pn.cr.autocompleteRequests?.length === 6 && only(pn.cr.autocompleteRequests, "seed", PH) && !("aiRequests" in pn.cr), `exit ${pn.code}; ${JSON.stringify(pn.cr).slice(0, 400)}`);
      check("T-P4: with no approval the plan is as before (the 2 unapproved seeds, no autocomplete request; then the clusters once they exist), and an approval with no time in approved/lock.json leaves the clusters planning", u1.code === 0 && u1.cr.count === 4 && only(u1.cr.items, "query", PS.slice(0, 2)) && u1.cr.autocompleteRequests?.length === 0 && u2.cr.count === 6 && only(u2.cr.items, "query", PH) && u3.cr.count === 6 && only(u3.cr.items, "query", PH) && u3.cr.autocompleteRequests?.length > 0 && only(u3.cr.autocompleteRequests, "seed", PH), JSON.stringify([u1.code, u1.cr.count, u2.cr.count, u3.cr.count]));
      // the assistants steps (AB-9): the program builds, locks and counts with the manifest's own args; ai-ask drives the work browser and is named below
      const aw = worldT("assistants", { "business.json": { name: "Sample Valley Realty", domain: TH, phone: "(555) 010-2000", kind: "real estate agent", market: { country: "US", language: "en" }, locations: [{ name: "Sampleville, CA", address: "1 Main St, Sampleville, CA 90000", serviceArea: ["Sampleville, CA", "Testburg, CA"] }], vocabulary: ["homes for sale", "real estate agent", "sell my house", "home valuation"], prep: { company: "Beta Realty", audiences: [{ label: "buyers", buy: "buy a home", sell: "sell a home" }], services: ["homes for sale", "sell my house"] } } }), lockF = path.join(aw.pewp, "captures", "ai-oneshot", "prompt-lock.json");
      tcheck("ai-prompt", await stepRun("ai-prompt", aw));
      tcheck("ai-lock", await stepRun("ai-lock", aw), " (and the lock holds the manifest's own --by text)");
      check("T: the lock the ai-lock step wrote holds the --by text of the manifest, word for word", fs.existsSync(lockF) && J(lockF).by === stepT("ai-lock").args[stepT("ai-lock").args.indexOf("--by") + 1] && J(lockF).by.length > 40, fs.existsSync(lockF) ? String(J(lockF).by) : "no lock file");
      W(path.join(aw.pewp, "captures", "ai-oneshot", "chatgpt-1.json"), { engine: "chatgpt", message: 1, promptHash: fs.existsSync(lockF) ? J(lockF).promptHash : "none", capturedAt: ago(0), browser: "work browser (Edge, US exit)", signedIn: false, answerText: "A reply that ignored the layout, written by the test.", answerSha256: "0" });
      tcheck("ai-count", await stepRun("ai-count", aw), " (one saved reply on file)");
      // the other script steps are NOT run here, one reason each; the K group above shows their BLOCKED path where one is cheap to reach
      const NOT_RUN_HERE = {
        verify: "it re-reads the captures of a whole run (report.json and analysis.sheet.json); its K group row shows the BLOCKED path, and test-verify.mjs builds the fixture run and proves every verdict",
        classify: "it reads business.json from intake and writes business-definition.md for the owner to approve; the K group shows its BLOCKED path with no business.json",
        doctor: "a network call (the latest Common Crawl release)", vantage: "a browser and the machine's egress (exit 4 when it cannot verify)", snapshot: "a crawl of the live site",
        psi: "a key (PSI_API_KEY) and the PageSpeed API", crux: "a key (CRUX_API_KEY) and the CrUX API", intake: "the owner's answers (NEEDS-INPUT)", "city-centres": "a read of a public map (a network host)",
        seeds: "the owner's vocabulary from intake, proposed for approval", "demand-bing": "a key (BING_WEBMASTER_KEY) and the Bing Webmaster API", "search-console": "a Search Console credential and its API",
        competitors: "a crawl of the competitors' sites", authority: "the Common Crawl link graph (a download of several GB)", "authority-anchors": "Common Crawl index reads (a network host)",
        "authority-classify": "the link opportunities that authority leaves (a crawl of the opportunity sites)", "authority-vet": "a visit to each opportunity site", local: "the local profile, pack, citations and reviews (captures, a browser)",
        forums: "the Reddit API and its token", "report-live": "every earlier step's output (a whole run)",
        "client-copy": "a finished run and a client file; test-client-copy.mjs builds it",
        "client-profile": "a finished run, its sheet of the stations and its rulings; test-client-profile.mjs builds them",
        "analysis-judge": "a headless model call (a network host); test-judge.mjs runs it with a fake model",
        "client-copy-pdf": "a headless browser prints the copy",
        "google-crawl": "it drives Google's Rich Results Test in the work browser (a third-party host); test-google-crawl.mjs runs it with a fake page; the K group shows its BLOCKED path with no position.json",
        "ai-ask": "it drives the work browser by running ai-ask-engine.mjs: the run opens that browser, never this test; it is proven on one live ask the head runs through the machine lock, and test-ai-ask-engine.mjs covers its asked.json path and its capture->count->import chain",
        "capture-collect": "it runs the antidetect collector (a browser and the network, capture-collect.mjs:74); the K group shows its BLOCKED path", "collect-demand": "the same collector, one family (capture-collect.mjs:43)", "collect-serp": "the same collector, one family", "collect-trends": "the same collector, one family", "collect-social": "the same collector, one family", "collect-ads": "the same collector, one family", "collect-index": "the same collector, one family", "collect-maps": "the same collector, one family", "collect-reviews": "the same collector, one family", "capture-maps": "the same collector, the maps grid only (capture-collect.mjs --maps-only)",
        "capture-directories": "it reads city directories over the network (capture-collect.mjs --directories-only, curl-only)",
        "phrase-worth": "it judges the held phrases and may ask Claude for the needs the table does not know; test-phrase-worth.mjs and test-phrase-hand.mjs run it with recorded answers, and the K group shows it with no business record",
        "phrases-check": "it reads the phrases Claude proposed and asks the Bing Webmaster API about them (a key and a network host); the K group shows it with no phrase to check",
        "confirm-profile": "it asks staff one question per place and waits for the answers; the K group shows it with no place",
        "rivals-check": "it makes one GET to each rival's evidence page (a network host)",
        "page-plan": "it needs targets.json and the approved business from the analysis; test-page-plan-step.mjs builds them",
        checker: "the rule program judges a snapshot folder; test-checker-rules.mjs builds it",
        "approve-business": "the head's sign-off written by rule through approve.mjs; test-sign-by-rule.mjs runs it with these args on fixture folders", "approve-seeds": "the head's sign-off written by rule through approve.mjs; test-sign-by-rule.mjs runs it with these args on fixture folders",
        "approve-competitors": "the head's sign-off written by rule through approve.mjs; test-sign-by-rule.mjs runs it with these args on fixture folders", "approve-targets": "the written rule signs a draft of the targets through approve.mjs; test-sign-draft.mjs runs it on fixture folders", "approve-plan": "the written rule signs a draft of the page plan through approve.mjs; test-sign-draft.mjs runs it on fixture folders", "approve-cost": "the head's sign-off of a research plan up to 150 requests, written by rule; test-sign-by-rule.mjs runs it with these args on fixture folders",
        "web-read": "it asks Claude's own web search (a model call); test-web-read.mjs runs it with a stand-in on fixture folders",
        "web-rivals": "it asks Claude's own web search (a model call); test-web-rivals.mjs runs it with a stand-in on fixture folders",
        actions: "it reads a finished report and a signed plan; test-actions.mjs runs it on fixture folders",
        "audit-writer": "it asks a headless model to write the client copy (an AI call); test-audit-writer.mjs runs it with a stand-in model on fixture folders",
      };
      const scriptSteps = man.steps.filter((s) => s.script).map((s) => s.id), tested = [...IMPORTERS.map((x) => x[0]), "autocomplete-import", "local-grid-plan", "local-grid-import", "research-plan", "research", "targets-validate", "ai-prompt", "ai-lock", "ai-count"];
      check(`T: the other ${Object.keys(NOT_RUN_HERE).length} script steps are named with one reason each (${Object.keys(NOT_RUN_HERE).join(", ")}); ${tested.length} + ${Object.keys(NOT_RUN_HERE).length} are the manifest's ${scriptSteps.length} script steps, none twice, none left out`, tested.length + Object.keys(NOT_RUN_HERE).length === scriptSteps.length && [...tested, ...Object.keys(NOT_RUN_HERE)].every((id) => scriptSteps.includes(id)) && new Set([...tested, ...Object.keys(NOT_RUN_HERE)]).size === scriptSteps.length, `script steps ${scriptSteps.join(", ")}; tested ${tested.join(", ")}`);
    }
    // ---------------- R: report-live run with its manifest args reads the checker step's result where that step writes it (SKILL-REPORT-1) ----------------
    {
      const st = man.steps.find((x) => x.id === "report-live"), cwdR = path.join(tmp, "r-report"), runDir = path.join(cwdR, "site-checks", "contract-test.test"), pewp = path.join(runDir, ".pewp"), sd = path.join(runDir, "snapshots", "2026-11-10");
      const vars = { url: SITE, client: "c", host: "contract-test.test", skill: path.join(here, ".."), runDir, pewp, work: path.join(runDir, "work"), data: cwdR }, rep = path.join(pewp, "report.json");
      W(path.join(sd, "_site.json"), { finishedAt: "2026-11-10T10:00:00Z", runs: 1, stoppedEarly: null, pages: [{ url: SITE, slug: "home", status: 200 }] });
      for (const [f, body] of [["site/robots.json", { status: 200, groups: [] }], ["site/sitemaps.json", { urlCount: 1 }], ["site/probes.json", { notFound: { finalStatus: 404 } }], ["pages/home/response.json", { headers: {} }]]) W(path.join(sd, f), body);
      const args = subst(st.args, vars).map((a, i, arr) => (arr[i - 1] === "--cwd" ? cwdR : a));
      const r1 = await run("report-live.mjs", args, { timeout: 120000 });
      check("R: report-live with its manifest args, a complete snapshot and no checker result: exit 3, the last line is the BLOCKED line for {work}/checker/.checks/causes.json naming the checker step, no report.json", r1.code === 3 && /^BLOCKED: no readable checker result at .*work[\\/]checker[\\/]\.checks[\\/]causes\.json .*\| unblocks: the checker step of pipeline\.json/.test(lastLine(r1.so)) && !fs.existsSync(rep), `exit ${r1.code}; ${r1.out.slice(-400)}`);
      W(path.join(vars.work, "checker", ".checks", "causes.json"), [{ id: "C01", severity: "high", rules: ["MET-001"], problem: "p", fix: "f", pages: 1, scripts: [] }]);
      const r2 = await run("report-live.mjs", args, { timeout: 120000 }), rcR = fs.existsSync(rep) ? J(rep)?.questions?.[0]?.facts?.rootCauses : null;
      check("R: with the checker step's causes.json at {work}/checker/.checks the same command exits 0 and report.json's rootCauses has total 1 and cacheFile work/checker/.checks/causes.json", r2.code === 0 && rcR?.value?.total === 1 && rcR.cacheFile === "work/checker/.checks/causes.json", `exit ${r2.code}; ${JSON.stringify(rcR)}; ${r2.out.slice(-300)}`);
    }
    // G0: every placeholder in a manifest step's args has a value in each vars object this suite substitutes with (the placeholder set comes from lib.substitute, never a copied list)
    {
      let bad = null;
      for (const v of seenVars) for (const st of man.steps.filter((x) => x.script)) { try { lib.substitute(st.args, v); } catch (e) { bad ||= `step ${st.id}: ${e.message}`; } }
      check("G0: every placeholder in pipeline.json args has a value in each test vars", seenVars.length >= 3 && !bad, bad || `only ${seenVars.length} vars objects seen`);
    }
    const net = fs.existsSync(netLog) ? fs.readFileSync(netLog, "utf8").trim() : "";
    check("contracts: nothing in this suite left the machine (network guard log empty)", !net, net);
  } finally { rmTmp(tmp); }
  return results;
}

const LT = "live-target.mjs", LG = "local-grid.mjs";
const MUTANTS = [
  { name: "a manifest placeholder no test vars has a value for", patches: [{ file: "../pipeline.json", from: "\"scripts/doctor.mjs\",\n   \"args\": [\n    \"{key}\",", to: "\"scripts/doctor.mjs\",\n   \"args\": [\n    \"{key}\", \"{nowhere}\"," }], expect: [/^G0:/] },
  { name: "a reuse does not write the pointer", patches: [{ file: LT, from: "pointer(last.dir, last.finishedAt, true); ", to: "" }], expect: [/^A: a REUSE/] },
  { name: "a new snapshot does not write the pointer", patches: [{ file: LT, from: "pointer(dir, fin, false); ", to: "" }], expect: [/^A: a new snapshot writes/, /^A: --fresh takes a new snapshot/] },
  { name: "a reuse says reused false", patches: [{ file: LT, from: "pointer(last.dir, last.finishedAt, true);", to: "pointer(last.dir, last.finishedAt, false);" }], expect: [/^A: a REUSE/] },
  { name: "a failed crawl moves the pointer", patches: [{ file: LT, from: "else { console.log(`FAILED ${dir} exit ${r.status}", to: "else { pointer(dir, null, false); console.log(`FAILED ${dir} exit ${r.status}" }], expect: [/^A: a failed crawl/] },
  { name: "local-grid BLOCKED is exit 0", patches: [{ file: LG, from: "process.exitCode = 3; }", to: "}" }], expect: [/^B: plan with no service-area cities/, /^B: plan with no query templates/, /^B: plan with no city centres/, /^B: import with no grid captures/] },
  { name: "local-grid BLOCKED line in the old wording", patches: [{ file: LG, from: "| unblocks: ${r.blocked.unblock}`);", to: ". To fix: ${r.blocked.unblock}`);" }], expect: [/^B: plan with no service-area cities/, /^B: import with no grid captures/] },
  { name: "local-grid lists the cities after the BLOCKED line", patches: [{ file: LG, from: "for (const b of r.plan?.blocked || []) console.log(`BLOCKED city ${b.city}: ${b.reason}. To fix: ${b.unblock}`);\n  if (r.status === \"blocked\") { console.log(`BLOCKED: ${r.blocked.reason} | unblocks: ${r.blocked.unblock}`); process.exitCode = 3; }", to: "if (r.status === \"blocked\") { console.log(`BLOCKED: ${r.blocked.reason} | unblocks: ${r.blocked.unblock}`); process.exitCode = 3; }\n  for (const b of r.plan?.blocked || []) console.log(`BLOCKED city ${b.city}: ${b.reason}. To fix: ${b.unblock}`);" }], expect: [/^B: plan with no city centres/] },
  { name: "local-grid: a partial plan is exit 3", patches: [{ file: LG, from: "for (const b of r.plan?.blocked || []) console.log(`BLOCKED city", to: "for (const b of r.plan?.blocked || []) process.exitCode = 3;\n  for (const b of r.plan?.blocked || []) console.log(`BLOCKED city" }], expect: [/^B: a partial plan/] },
  { name: "report-live: a missing snapshot is exit 1 again", patches: [{ file: "report-live.mjs", from: "(the snapshot step of pipeline.json)`); process.exit(3); }", to: "(the snapshot step of pipeline.json)`); process.exit(1); }" }], expect: [/^K: report-live: on a bare fixture/] },
  { name: "psi: a missing key does not block", patches: [{ file: "psi.mjs", from: "if (!key) throw new Blocked(UNBLOCK);", to: "" }], expect: [/^K: psi: on a bare fixture/] },
  { name: "research-lib runCli: a Blocked step exits 1", patches: [{ file: "research-lib.mjs", from: "if (e instanceof Blocked) { console.log(`BLOCKED: ${e.unblock}`); process.exitCode = 3; return; }", to: "if (e instanceof Blocked) { console.log(`BLOCKED: ${e.unblock}`); process.exitCode = 1; return; }" }], expect: [/^K: seeds: on a bare fixture/, /^K: research-plan: on a bare fixture/, /^K: psi: on a bare fixture/] },
  { name: "intake: no BLOCKED last line", patches: [{ file: "intake.mjs", from: "console.log(`BLOCKED: intake needs the owner's answers | unblocks: answer the questions above in ${path.join(ctx.pewp, \"intake-answers.json\")} and run intake again`);", to: "" }], expect: [/^C: its LAST line is/] },
  { name: "intake: no NEEDS-INPUT line", patches: [{ file: "intake.mjs", from: "console.log(`NEEDS-INPUT intake: ${r.questions.filter((q) => !q.optional).length} question(s) for the owner", to: "void (`NEEDS-INPUT intake: ${r.questions.filter((q) => !q.optional).length} question(s) for the owner" }], expect: [/^C: intake without the owner's answers keeps/] },
  { name: "intake: exit 0 with questions open", patches: [{ file: "intake.mjs", from: "process.exit(3);\n});", to: "process.exit(0);\n});" }], expect: [/^C: intake without the owner's answers keeps/] },
  { name: "[adopt] the capture list is rewritten on every run", patches: [{ file: "research.mjs", from: "if (JSON.stringify(next) === JSON.stringify(prev)) return false;", to: "if (false) return false;" }], expect: [/^T-R3: research-plan run again/] },
  { name: "[adopt] the date counts as a change", patches: [{ file: "research.mjs", from: "{ generatedAt: was, ...prev } = J(file, {})", to: "{ ...prev } = J(file, {})" }], expect: [/^T-R3: research-plan run again/] },
  { name: "[adopt] the capture list is never rewritten", patches: [{ file: "research.mjs", from: "if (JSON.stringify(next) === JSON.stringify(prev)) return false;", to: "return false;" }], expect: [/^T-R3: a new seed changes/] },
  { name: "[adopt] research-plan writes no evidence of its own", patches: [{ file: "research.mjs", from: "W(path.join(ctx.rdir, \"research-plan.json\"), ", to: "void (" }], expect: [/^T-R3: research-plan run again/, /^T: research-plan: run with its manifest args/] },
  { name: "[plan] clusters made before the approval plan the captures", patches: [{ file: "research.mjs", from: "Date.parse(cl.generatedAt) > Date.parse(at)", to: "true" }], expect: [/^T-P1: /] },
  { name: "[plan] clusters made after the approval are passed over too", patches: [{ file: "research.mjs", from: "Date.parse(cl.generatedAt) > Date.parse(at)", to: "false" }], expect: [/^T-P3: /] },
  { name: "[plan] an approval with no time in the lock passes the clusters over", patches: [{ file: "research.mjs", from: "(!at || ", to: "(" }], expect: [/^T-P4: /] },
  { name: "[plan] a first unapproved plan lists no seeds", patches: [{ file: "research.mjs", from: "{ universe: \"seeds\", queries: (readStep(ctx, \"seeds\")?.queries || []).map((s) => s.query) }", to: "{ universe: \"seeds\", queries: [] }" }], expect: [/^T-P4: /] },
  { name: "[plan] the AI questions and autocomplete still come from the clusters", patches: [{ file: "research.mjs", from: "const heads = fromSeeds ? universe : ", to: "const heads = false ? universe : " }], expect: [/^T-P1: /] },
  { name: "[plan] autocomplete stops at 20 approved seeds", patches: [{ file: "research.mjs", from: "(fromSeeds ? heads : heads.slice(0, 20))", to: "heads.slice(0, 20)" }], expect: [/^T-P1: /] },
  { name: "[plan] the file does not say which list it used", patches: [{ file: "research.mjs", from: "generatedAt: iso(), ...source, ", to: "generatedAt: iso(), " }], expect: [/^T-P2: /] },
  { name: "[plan] the passed-over clusters are not named", patches: [{ file: "research.mjs", from: "...(heads ? { clustersPassedOver: { generatedAt: cl.generatedAt, approvedAt: at, count: heads.length } } : {})", to: "...{}" }], expect: [/^T-P2: /] },
  { name: "[plan] the dry run does not print which list", patches: [{ file: "research.mjs", from: "console.log(`  capture list from: ", to: "void (`  capture list from: " }], expect: [/^T-P2: /] },
  { name: "local-grid: the remembered cities are never read", patches: [{ file: LG, from: "const only = cities || cfg.cities || null;", to: "const only = cities || null;" }], expect: [/^T: a plan narrowed by --cities is remembered/] },
  { name: "local-grid: the narrowed cities are never written", patches: [{ file: LG, from: ", ...(only ? { cities: only } : {})", to: "" }], expect: [/^T: a plan narrowed by --cities is remembered/] },
  { name: "local-grid: the file beats the flag", patches: [{ file: LG, from: "const only = cities || cfg.cities || null;", to: "const only = cfg.cities || cities || null;" }], expect: [/^T: --cities beats config\.json/] },
  { name: "local-grid: a city outside the service area is dropped", patches: [{ file: LG, from: "if (unknown.length) return { status: \"blocked\",", to: "if (false) return { status: \"blocked\"," }], expect: [/^T: a config\.json city that is not a service-area city/, /^T: a --cities name that is not a service-area city/] },
  { name: "local-grid: a --cities name outside the service area is taken", patches: [{ file: LG, from: "const unknown = (only || []).filter(", to: "const unknown = (cities ? [] : only || []).filter(" }], expect: [/^T: a --cities name that is not a service-area city/] },
  { name: "local-grid: config.json cities that is not a list goes on", patches: [{ file: LG, from: "if (!cities && Object.hasOwn(cfg, \"cities\")", to: "if (false && Object.hasOwn(cfg, \"cities\")" }], expect: [/^T: config\.json cities that is not a list/] },
  { name: "local-grid: the capture template has no method", patches: [{ file: LG, from: "method: \"maps-viewport\", viewport: { lat:", to: "viewport: { lat:" }], expect: [/^T: local-grid-import counts the capture made from its request's template/] },
  { name: "capture-maps: the maps half is beta-off always, so a bare fixture with maps ON no longer blocks", patches: [{ file: "capture-collect.mjs", from: "if (!h.halves.maps.on || h.halves.maps.blocked) {", to: "if (true) {" }], expect: [/^K: capture-maps: on a bare fixture/] },
  { name: "report-live: the manifest's --checks folder is not read", patches: [{ file: "report-live.mjs", from: 'path.join(checksDir || path.join(snapDir, ".checks"), "causes.json")', to: 'path.join(snapDir, ".checks", "causes.json")' }], expect: [/^R: report-live with its manifest args/, /^R: with the checker step's causes\.json/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-step-contracts.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "STEP CONTRACTS", scenarios, MUTANTS, scriptsDir, argv: A }));
}
