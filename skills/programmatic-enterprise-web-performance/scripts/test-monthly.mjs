// Usage: node test-monthly.mjs [--scripts <dir>] [--no-mutants] [--mutants] [--mutant <text>] [--json]
// Test of the monthly run's parts (job MONTHLY-RUN): each measure run keeps the marks of what it asked and a month with other questions is never called a
// gain or a loss; a new dated AI sitting for the same locked questions, older replies untouched; an earlier sitting's replies are not this month's; the
// low click-through rule leaves out showings that look automated and says how many. Every business and phrase is invented. Offline: the network guard is on.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main, runner, checker, testTmp, J, W } from "./lib-test-kit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const scriptsDir = path.resolve(argv.includes("--scripts") ? argv[argv.indexOf("--scripts") + 1] : here);
const FIX = path.join(here, "..", "fixtures");
const HOST = "copper-creek.test", URL_ = "https://" + HOST + "/";
const BIZ = { name: "Copper Creek Homes", domain: HOST, phone: "(555) 010-2000", kind: "real estate agent", market: { country: "US", language: "en" },
  intake: { confirmedAt: "2026-01-01T00:00:00Z" }, competitors: [],
  prep: { areas: ["Elmford", "Oakton"], services: ["homes for sale", "condos for sale"] },
  rankTracking: { locations: ["Elmford, CA", "Oakton, CA"] } };
const CLEAR = ["BING_WEBMASTER_KEY", "CRUX_API_KEY", "GOOGLE_SERVICE_ACCOUNT_JSON", "GSC_SERVICE_ACCOUNT_FILE", "GSC_SERVICE_ACCOUNT_JSON_B64", "GSC_TOKEN_FILE", "GEMINI_API_KEY"];
const Q1 = "porch repair elmford";

const cluster = (extra = []) => ({ ...J(path.join(FIX, "pewp", "targets.json")).clusters[0], id: "c-porch", primaryQuery: Q1, queries: [Q1, ...extra], questions: ["who repairs porches in elmford"], location: "Elmford, CA", targetPage: "new" });
const targets = (extra) => ({ ...J(path.join(FIX, "pewp", "targets.json")), clusters: [cluster(extra)] });
const rankCapture = (day, position) => ({ query: Q1, engine: "google", location: "Elmford, CA", locationShown: "Elmford, CA", device: "mobile", language: "en", capturedAt: day + "T08:00:00Z", capturedIn: "a person, signed out",
  organic: Array.from({ length: 12 }, (_, i) => ({ position: i + 1, url: i + 1 === position ? URL_ + "porch" : "https://other-" + i + ".test/" })) });
const aiCapture = (day, cited, extra = {}) => ({ question: "who repairs porches in elmford", engine: "chatgpt", capturedAt: day + "T09:00:00Z", capturedIn: "a person", citedDomains: cited ? [HOST] : ["other-1.test"], ...extra });
const files = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort().map((f) => f + ":" + fs.readFileSync(path.join(dir, f), "utf8")).join("\n") : "");

async function scenarios(dir) {
  const out = []; const check = checker(out);
  const tmp = testTmp("pewp-monthly-"), home = path.join(tmp, "home"); fs.mkdirSync(home, { recursive: true });
  const run = runner(dir, home, path.join(tmp, "net.log"), CLEAR);
  let n = 0;
  const world = () => { const cwd = path.join(tmp, "w" + n++), pewp = path.join(cwd, "site-checks", HOST, ".pewp"); W(path.join(pewp, "business.json"), BIZ); return { cwd, pewp }; };
  const measure = (w, today) => run("measure.mjs", [URL_, "--today", today, "--cwd", w.cwd], { timeout: 120000 });
  const at = (w, ...p) => path.join(w.pewp, ...p);
  const json = (w, ...p) => { try { return J(at(w, ...p)); } catch { return {}; } };
  const text = (w, ...p) => { try { return fs.readFileSync(at(w, ...p), "utf8"); } catch { return ""; } };
  const month = async (w, today, position, cited) => { W(at(w, "captures", "serp", "a.json"), rankCapture(today, position)); W(at(w, "captures", "ai", "a.json"), [aiCapture(today, cited), aiCapture(today, cited, { location: "" })]); return measure(w, today); };

  // ---------------- the marks of what a run asked
  const A = world();
  W(at(A, "targets.json"), targets([]));
  W(at(A, "research", "seeds.json"), { seeds: ["porch repair"] });
  W(at(A, "captures", "local", "grid", "requests.json"), [{ query: "porch repair", lat: 1, lng: 2 }]);
  W(at(A, "captures", "ai-oneshot", "prompt-lock.json"), { promptHash: "a".repeat(64) });
  const r1 = await month(A, "2026-01-10", 2, true), r2 = await month(A, "2026-02-10", 9, false);
  const m1 = json(A, "measure", "2026-01-10", "questions.json"), d2 = json(A, "measure", "2026-02-10", "diff.json");
  check("marks: a run keeps a mark of the targets, seeds, questions, AI prompt and map points", r1.code === 0 && ["targets", "seeds", "questions", "aiPrompt", "mapPoints"].every((k) => typeof m1[k] === "string" && m1[k].length >= 12), r1.out + JSON.stringify(m1));
  check("marks: the same questions two months in a row are compared (rank move and AI change)", r2.code === 0 && d2.questions && Array.isArray(d2.questions.changed) && d2.questions.changed.length === 0 && (d2.rankChanges || []).some((c) => c.significant) && (d2.aiChanges || []).length > 0, r2.out + JSON.stringify(d2.questions) + JSON.stringify(d2.rankChanges));
  const it2 = await run("iterate.mjs", [URL_, "--from-working", "--cwd", A.cwd, "--today", "2026-02-11"]);
  const i2 = json(A, "iterate", "report.json");
  check("marks: iterate raises the lost place when the questions are the same", it2.code === 0 && JSON.stringify(i2.underperforming || []).includes("lost-positions"), it2.out + JSON.stringify(i2.underperforming));

  W(at(A, "targets.json"), targets(["porch builder elmford"]));
  const r3 = await month(A, "2026-03-10", 12, true);
  const d3 = json(A, "measure", "2026-03-10", "diff.json"), f3 = json(A, "measure", "2026-03-10", "findings.json"), md3 = text(A, "measure", "2026-03-10", "diff.md"), rep3 = text(A, "measure", "2026-03-10", "report.md");
  check("changed: new targets are named as changed, with the mark of the questions", r3.code === 0 && d3.questions?.changed?.includes("targets"), r3.out + JSON.stringify(d3.questions));
  check("changed: new targets hold back the rank moves only, the AI answers are still compared", (d3.rankChanges || []).length === 0 && !d3.rankGains?.length && !d3.rankLosses?.length && (d3.aiChanges || []).length > 0 && !d3.questions?.changed?.includes("questions"), JSON.stringify([d3.questions?.changed, d3.rankChanges, d3.aiChanges]));
  check("changed: diff.md and report.md say \"Questions changed\"", md3.includes("Questions changed") && rep3.includes("Questions changed"), md3 + rep3);
  check("changed: no finding says it got worse since the last run", !(f3.findings || []).some((f) => /since the last run|rate fell/.test(f.title)), JSON.stringify(f3.findings));
  const it3 = await run("iterate.mjs", [URL_, "--from-working", "--cwd", A.cwd, "--today", "2026-03-11"]);
  const i3 = json(A, "iterate", "report.json");
  check("changed: iterate raises no lost place or lost citation and says \"Questions changed\"", it3.code === 0 && !/lost-positions|citation-dropped/.test(JSON.stringify(i3.underperforming || [])) && text(A, "iterate", "report.md").includes("Questions changed"), it3.out + text(A, "iterate", "report.md"));

  W(at(A, "captures", "ai-oneshot", "prompt-lock.json"), { promptHash: "b".repeat(64) });
  await month(A, "2026-04-10", 3, false);
  const d4 = json(A, "measure", "2026-04-10", "diff.json");
  check("changed: another AI prompt holds back the AI changes only, the rank move is still compared", JSON.stringify(d4.questions?.changed) === JSON.stringify(["aiPrompt"]) && (d4.aiChanges || []).length === 0 && (d4.rankChanges || []).length > 0, JSON.stringify([d4.questions, d4.aiChanges, d4.rankChanges]));

  fs.writeFileSync(at(A, "measure", "2026-04-10", "questions.json"), "not json");
  await month(A, "2026-05-10", 4, false);
  check("no marks: an earlier run that kept none is named as such", /kept no marks/.test(text(A, "measure", "2026-05-10", "diff.md")) && /kept no marks/.test(text(A, "measure", "2026-05-10", "report.md")), text(A, "measure", "2026-05-10", "diff.md"));

  // ---------------- a new sitting for the same locked questions
  const S = world();
  const one = (...a) => run("ai-oneshot.mjs", [a[0], URL_, ...a.slice(1), "--cwd", S.cwd]);
  const none = await one("lock", "--new-sitting");
  check("sitting: never locked = BLOCKED, nothing is written", none.code === 3 && !fs.existsSync(at(S, "captures", "ai-oneshot")), none.out);
  await one("build"); const lk = await one("lock", "--by", "test");
  const flat = at(S, "captures", "ai-oneshot"), lockFile = path.join(flat, "prompt-lock.json");
  const first = json(S, "captures", "ai-oneshot", "prompt-lock.json");
  W(path.join(flat, "chatgpt-1.json"), { engine: "chatgpt", message: 1, promptHash: first.promptHash, capturedAt: "2026-01-02T00:00:00Z", answerText: "the old reply" });
  W(lockFile, { ...first, lockedAt: "2026-01-01T00:00:00Z" });
  const before = files(flat);
  const ns = await one("lock", "--new-sitting");
  const days = fs.existsSync(flat) ? fs.readdirSync(flat).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)) : [];
  const second = days.length ? json(S, "captures", "ai-oneshot", days[0], "prompt-lock.json") : {};
  check("sitting: a new dated folder holds the same locked questions, by the same reader", lk.code === 0 && ns.code === 0 && days.length === 1 && second.promptHash === first.promptHash && second.text1 === first.text1 && second.by === "test", ns.out + days.join());
  check("sitting: the older sitting's files stay byte for byte", files(flat) === before, files(flat));
  if (days.length) W(path.join(flat, days[0], "chatgpt-1.json"), { engine: "chatgpt", message: 1, promptHash: first.promptHash, capturedAt: "2026-01-03T00:00:00Z", answerText: "this month's reply" });
  const again = await one("lock", "--new-sitting");
  check("sitting: asked again the same month, no second folder is opened", again.code === 0 && /still open/.test(again.out) && fs.readdirSync(flat).filter((x) => /^\d{4}-/.test(x)).length === 1, again.out);
  W(path.join(S.pewp, "business.json"), { ...BIZ, name: "Copper Creek Group" });
  const changed = await one("lock", "--new-sitting");
  check("sitting: other questions than the locked ones are REFUSED", changed.code === 1 && /REFUSED|questions changed/.test(changed.out), changed.out);

  // ---------------- last sitting's counted replies are not this month's
  const O = world();
  W(at(O, "targets.json"), targets([]));
  W(at(O, "captures", "ai", "chatgpt-oneshot-q1.json"), aiCapture("2026-01-10", true, { promptHash: "a".repeat(64) }));
  W(at(O, "captures", "ai-oneshot", "2026-02-10", "prompt-lock.json"), { promptHash: "a".repeat(64) });
  await measure(O, "2026-02-10");
  const ai = json(O, "measure", "2026-02-10", "ai.json");
  check("sitting: an empty new sitting makes the AI part wait for a person, the old replies are not counted again", ai.status === "waiting" && (ai.rows || []).length === 0, JSON.stringify(ai));

  // ---------------- MSR-004 and showings that look automated
  const M = await import(pathToFileURL(path.join(dir, "measure.mjs")).href);
  const R = world();
  const places = ["fresno", "visalia", "merced", "redding"];
  const rows = [...places.map((p) => "realtor " + p), "copper creek porch guide"].map((q) => ({ keys: [q], impressions: 60, clicks: 0, ctr: 0, position: 2 }));
  const off = (source) => ({ status: "blocked", blocked: { source, reason: "off", unblock: "off" } });
  const cur = { gsc: { status: "ok", fetchedAt: "2026-02-10T00:00:00Z", windows: { current: { start: "2026-01-10", end: "2026-02-06" } }, tables: { current: { query: rows, queryPage: [] } } },
    index: off("gsc"), rankings: off("rank"), ai: off("ai"), crux: off("crux"), authority: off("cc"), conversions: off("conv") };
  const cfg = { ...M.DEFAULT_CONFIG };
  const res = M.evaluateRules(cur, null, { baseline: true }, cfg, { present: true, clusters: [], queries: rows.map((r) => r.keys[0]), pages: [] }, { pewp: R.pewp }, M.DEFAULT_CTR_CURVE);
  const low = res.findings.filter((f) => f.rule === "MSR-004").map((f) => f.title);
  check("MSR-004: showings that look automated raise no low click-through finding, the other phrase still does", low.length === 1 && low[0].includes("porch guide"), low.join(" | "));
  const note = (res.notes || []).find((x) => x.rule === "MSR-004");
  check("MSR-004: it says how many showings it left out", note && note.showings === 240 && note.phrases === 4 && /240 showings/.test(note.note), JSON.stringify(res.notes));

  // ---------------- which mark holds which comparison
  const Q = await import(pathToFileURL(path.join(dir, "lib-question-marks.mjs")).href);
  const held = (k) => { const h = Q.heldBy([k]); return Object.keys(h).filter((x) => h[x]).sort().join(); };
  const table = ["targets", "seeds", "questions", "aiPrompt", "promptMap", "mapPoints"].map((k) => k + "=" + held(k)).join(" ");
  check("held: targets hold ranks, seeds nothing, questions the AI, the AI prompt the AI and the prompt map, map points the grid", table === "targets=rank seeds= questions=ai aiPrompt=ai,prompts promptMap=prompts mapPoints=grid", table);
  const t1 = { present: true, clusters: [cluster()] }, t2 = { present: true, clusters: [{ ...cluster(), questions: ["who fixes a porch"] }] };
  const qa = [{ question: "a", clusterId: "c" }], qp = [...qa, { question: "p", promptId: "x" }];
  check("held: another question changes the questions mark, not the targets mark; a prompt-map row changes neither", Q.marksOf(tmp, { targets: t1 }).targets === Q.marksOf(tmp, { targets: t2 }).targets && Q.marksOf(tmp, { questions: qa }).questions === Q.marksOf(tmp, { questions: qp }).questions && Q.marksOf(tmp, { questions: qa }).questions !== Q.marksOf(tmp, { questions: [{ question: "b" }] }).questions);

  // ---------------- marks that only one run has, and runs without marks
  const U = world();
  W(at(U, "targets.json"), targets([]));
  await month(U, "2026-01-10", 2, true);
  W(at(U, "captures", "local", "grid", "requests.json"), [{ query: "porch repair", lat: 1, lng: 2 }]);
  await month(U, "2026-02-10", 2, true);
  check("unknown: a mark only one of the two runs kept is said to be not known", /not known whether the questions were the same/i.test(text(U, "measure", "2026-02-10", "report.md")) && /map points/.test(text(U, "measure", "2026-02-10", "diff.md")), text(U, "measure", "2026-02-10", "diff.md"));
  fs.writeFileSync(at(U, "measure", "2026-02-10", "questions.json"), "not json");
  await month(U, "2026-03-10", 2, true);
  // the rank moves line stands under the Search Console tables, which are off here: the writer is called on a diff as measure makes it
  const gone = { status: "blocked", blocked: { source: "off", reason: "off", unblock: "off" } };
  const line = (questions) => {
    const d = path.join(tmp, "rep" + n++); fs.mkdirSync(d);
    M.writeReport(d, { cfg: { ...M.DEFAULT_CONFIG, domain: HOST }, cur: { gsc: gone, index: gone, bing: gone, crux: gone, rankings: { ...gone, rows: [] }, ai: { ...gone, rows: [] }, authority: gone, conversions: gone }, date: "2026-03-10", plan: { lines: [] }, rules: { findings: [], blocked: [] }, prompts: null,
      diff: { previousDate: "2026-02-10", gsc: { note: "windows", queries: { gains: [], losses: [], newKeys: [], lostKeys: [] }, pages: { gains: [], losses: [] } }, rankChanges: [{ query: Q1, from: 2, to: 2 }], questions } });
    return fs.readFileSync(path.join(d, "report.md"), "utf8").split("\n").find((l) => l.includes("Rank moves")) || "";
  };
  check("unknown: report.md never says \"no real moves\" alone when the questions are not known", /not known whether the questions were the same/.test(line({ changed: null, unknown: [] })) && /not known/.test(line({ changed: [], unknown: ["mapPoints"] })) && /no real moves/.test(line({ changed: [], unknown: [] })), line({ changed: null, unknown: [] }));
  const itU = await run("iterate.mjs", [URL_, "--from-working", "--cwd", U.cwd, "--today", "2026-03-11"]);
  check("unknown: iterate never says \"No cluster lost ground\" alone when the questions are not known", itU.code === 0 && /None[^\n]*not known whether the questions were the same/i.test(text(U, "iterate", "report.md")), itU.out + text(U, "iterate", "report.md"));

  // ---------------- a capture compared with itself, and a place with no row now, are "not read this month"
  const N = world();
  W(at(N, "targets.json"), targets([]));
  const gridFile = { status: "ok", points: [], solv: [], summaries: [] };
  W(at(N, "local", "2026-01-02", "grid.json"), gridFile); W(at(N, "local", "2026-01-05", "grid.json"), gridFile);
  await month(N, "2026-01-10", 2, true);
  await measure(N, "2026-02-10");   // nothing new was saved
  const dN = json(N, "measure", "2026-02-10", "diff.json");
  check("not read: last month's captures are not compared with themselves", (dN.rankChanges || []).length === 0 && (dN.aiChanges || []).length === 0 && /Not read this month/.test(text(N, "measure", "2026-02-10", "report.md")) && /Not read this month/.test(text(N, "measure", "2026-02-10", "diff.md")), JSON.stringify([dN.rankChanges, dN.aiChanges, dN.notRead]));
  check("not read: the same map grids are not told twice", dN.grid === null && /map grid/.test(JSON.stringify(dN.notRead || [])), JSON.stringify([dN.grid, dN.notRead]));
  const itN = await run("iterate.mjs", [URL_, "--from-working", "--cwd", N.cwd, "--today", "2026-02-11"]);
  check("not read: iterate says so too", itN.code === 0 && /Not read this month/.test(text(N, "iterate", "report.md")), itN.out + text(N, "iterate", "report.md"));
  fs.rmSync(at(N, "captures", "serp", "a.json")); fs.rmSync(at(N, "captures", "ai", "a.json"));
  await measure(N, "2026-03-10");
  const dN3 = json(N, "measure", "2026-03-10", "diff.json");
  check("not read: a place and a question with no row now are named, not dropped in silence", (dN3.notRead || []).some((x) => /porch repair elmford/.test(x)) && (dN3.notRead || []).some((x) => /who repairs porches/.test(x)), JSON.stringify(dN3.notRead));
  const pm = (d, at_) => ({ date: d, rows: [{ id: "p1", prompt: "who repairs porches", engines: { chatgpt: { named: true, cited: false, at: at_ } } }] });
  const dp = M.diffPromptMonths(pm("2026-01-10", "2026-01-09"), pm("2026-02-10", "2026-01-09"));
  check("not read: a prompt answer of the same day as last month's is not compared", (dp.notRead || []).length === 1 && dp.changes.length === 0, JSON.stringify(dp));

  // ---------------- the newest Search Console read, whatever its folder is called after the date
  const L = await import(pathToFileURL(path.join(dir, "lib-loop-needs.mjs")).href);
  const G = world();
  const gscOf = (end, q) => ({ status: "ok", windows: { current: { start: "2026-01-01", end } }, tables: { current: { query: [{ keys: [q], impressions: 1, clicks: 0, position: 2 }] } } });
  W(at(G, "measure", "2026-02-01", "gsc.json"), gscOf("2026-01-28", "older"));
  W(at(G, "measure", "2026-02-20-by-hand", "gsc.json"), gscOf("2026-02-17", "newer"));
  check("newest read: a folder named date plus a word is read too", L.newestExport(G.pewp)?.rows[0].query === "newer" && L.newestExport(G.pewp, { upTo: "2026-02-20" })?.rows[0].query === "newer", JSON.stringify(L.newestExport(G.pewp)));

  // ---------------- Search Console: a read no newer than last month's run is not this month's, and the reports say so
  const C = world();
  W(at(C, "targets.json"), targets([]));
  W(at(C, "measure", "2026-01-05-by-hand", "gsc.json"), { ...gscOf("2026-01-03", "older"), fetchedAt: "2026-01-05T08:00:00Z" });
  await month(C, "2026-01-10", 2, true); await month(C, "2026-02-10", 2, true);
  const itC = await run("iterate.mjs", [URL_, "--from-working", "--cwd", C.cwd, "--today", "2026-02-11"]);
  const oldRead = /Search Console was last read on 2026-01-05[^\n]*2026-01-10/;
  check("console: a newest read older than last month's run is said in report.md, diff.md and iterate", itC.code === 0 && ["report.md", "diff.md"].every((f) => oldRead.test(text(C, "measure", "2026-02-10", f))) && oldRead.test(text(C, "iterate", "report.md")), itC.out + text(C, "measure", "2026-02-10", "diff.md") + text(C, "iterate", "report.md"));
  W(at(C, "measure", "2026-02-09-by-hand", "gsc.json"), { ...gscOf("2026-02-06", "newer"), fetchedAt: "2026-02-09T08:00:00Z" });
  await run("iterate.mjs", [URL_, "--from-working", "--cwd", C.cwd, "--today", "2026-02-12"]);
  check("console: a read after last month's run is not called old", text(C, "iterate", "report.md") !== "" && !/Search Console was last read/.test(text(C, "iterate", "report.md")), text(C, "iterate", "report.md"));
  const cRow = (fetchedAt, value) => ({ query: Q1, engine: "google", source: "search-console", location: "all", device: "mobile", language: "en", impressions: 900, clicks: 9, position: { value, fetchedAt, source: "Search Console" } });
  const cRun = (date, row) => ({ date, rankings: { status: "ok", rows: [row] }, ai: { status: "ok", rows: [] } });
  const moved = (at_, value) => { try { return M.diffRuns(cRun("2026-01-10", cRow("2026-01-04T00:00:00Z", 2)), cRun("2026-02-10", cRow(at_, value)), M.DEFAULT_CONFIG); } catch (e) { return { error: String(e.stack) }; } };
  const cOld = moved("2026-01-04T00:00:00Z", 2), cNew = moved("2026-02-10T00:00:00Z", 9);
  check("console: a place from last month's own read is not compared with itself, one from a new read is compared", cOld.rankChanges?.length === 0 && cOld.notRead.length === 1 && cNew.rankChanges?.length === 1 && cNew.notRead.length === 0, JSON.stringify([cOld, cNew]));

  // ---------------- what a monthly run made does not make a later resume's steps stale
  const P = await import(pathToFileURL(path.join(dir, "lib-pipeline.mjs")).href);
  const I = world();
  W(at(I, "research", "bing.json"), {}); W(at(I, "plan.json"), {});
  const out0 = at(I, "plan.json"), inp = at(I, "research", "bing.json");
  fs.utimesSync(out0, new Date("2026-01-01T00:00:00Z"), new Date("2026-01-01T00:00:00Z"));
  const newer = () => P.inputNewer({ inputs: [inp.replace(/\\/g, "/")] }, { pewp: I.pewp.replace(/\\/g, "/") }, [{ path: out0, glob: out0, out: true, mtimeMs: fs.statSync(out0).mtimeMs }]);
  const before_ = newer();
  W(at(I, "month.json"), { made: { ".pewp/research/bing.json": fs.statSync(inp).mtimeMs } });
  const skippedNow = newer();
  fs.utimesSync(inp, new Date(), new Date(Date.now() + 5000));
  check("month: a file the monthly run made is skipped only while its time is the recorded one", !!before_ && skippedNow === null && !!newer(), JSON.stringify([before_, skippedNow, newer()]));

  // ---------------- --never-browser: no lab pass, no Edge; a wall stays a wall
  const seam = path.join(tmp, "seam.mjs"), seamLog = path.join(tmp, "seam.log");
  fs.writeFileSync(seam, [
    'import fs from "node:fs";',
    'const log = (s) => fs.appendFileSync(process.env.SEAM_LOG, s + "\\n");',
    'const page = (url) => (new URL(url).pathname === "/" ? { status: 200, headers: { "content-type": "text/html" }, body: "<html><head><title>Home</title></head><body><h1>Home</h1></body></html>" } : { status: 404, headers: {}, body: "nope" });',
    'const wall = { status: 403, headers: {}, body: "Forbidden: this address may not read the site." };',
    'const via = (name) => async (url) => { log(name); return process.env.SEAM_WALL ? wall : page(url); };',
    'export const readers = { plain: via("plain"), socks: via("socks"), usEdge: via("us-edge"), laptopEdge: via("laptop-edge") };',
    'export const launchBrowser = async () => { log("headless-chrome"); throw new Error("TEST: no browser"); };', ""].join("\n"));
  const snap = async (name, walled) => {
    fs.rmSync(seamLog, { force: true });
    const outDir = path.join(tmp, name);
    const r = await run("snapshot-site.mjs", ["http://127.0.0.1:9/", outDir, "--never-browser", "--country", "US", "--gap-ms", "0", "--retry-wait-ms", "100"], { env: { PEWP_SNAPWALL_SEAM: pathToFileURL(seam).href, SEAM_LOG: seamLog, SEAM_WALL: walled ? "1" : "", PEWP_NO_REAL_EDGE: "1" } });
    let site = {}; try { site = J(path.join(outDir, "_site.json")); } catch {}
    return { code: r.code, out: r.out, site, calls: fs.existsSync(seamLog) ? fs.readFileSync(seamLog, "utf8") : "" };
  };
  const s1 = await snap("snap-wall", true);
  check("never browser: a wall is BLOCKED and no Edge is asked", s1.code === 3 && /plain/.test(s1.calls) && !/edge/.test(s1.calls), s1.code + " " + s1.calls + s1.out);
  const s2 = await snap("snap-open", false);
  check("never browser: an open site is read with no lab pass in a browser", s2.code === 0 && !/headless-chrome|edge/.test(s2.calls) && /never-browser/.test(String(s2.site.browserSkipped)), s2.code + " " + s2.calls + s2.out);

  // ---------------- a full run does not reuse a snapshot that has no lab speed because of the monthly run
  const labCwd = path.join(tmp, "lab"), shots = path.join(labCwd, "site-checks", "127.0.0.1", "snapshots"), yesterday = new Date(Date.now() - 864e5).toISOString();
  W(path.join(shots, yesterday.slice(0, 10), "_site.json"), { finishedAt: yesterday, neverBrowser: s2.site.neverBrowser, pages: [{ url: "http://127.0.0.1:9/", status: 200 }] });
  const live = async (...a) => { fs.rmSync(seamLog, { force: true }); const r = await run("live-target.mjs", ["http://127.0.0.1:9/", "--cwd", labCwd, "--", "--gap-ms", "0", ...a], { env: { PEWP_SNAPWALL_SEAM: pathToFileURL(seam).href, SEAM_LOG: seamLog, SEAM_WALL: "", PEWP_NO_REAL_EDGE: "1" } }); return { ...r, calls: fs.existsSync(seamLog) ? fs.readFileSync(seamLog, "utf8") : "" }; };
  const again2 = await live("--never-browser");
  check("lab speed: another monthly run reuses the monthly snapshot", /REUSE/.test(again2.out) && again2.calls === "", again2.out);
  const full = await live();
  check("lab speed: a full run sees that it is missing and reads the site again", !/REUSE/.test(full.out) && /headless-chrome/.test(full.calls), full.out + full.calls);

  return out;
}

const MUTANTS = [
  { name: "other questions are compared as if nothing changed", expect: [/hold back the rank moves only/], patches: [{ file: "lib-question-marks.mjs", from: "  if (held.rank) { diff.rankChanges = [];", to: "  if (false) { diff.rankChanges = [];" }] },
  { name: "iterate does not look at the marks", expect: [/iterate raises no lost place/], patches: [{ file: "iterate.mjs", from: "  if (prev && !held.rank) {", to: "  if (prev) {" }] },
  { name: "an earlier sitting's replies are counted again", expect: [/empty new sitting/], patches: [{ file: "measure.mjs", from: "caps = sitting ? loaded.caps.filter(", to: "caps = false ? loaded.caps.filter(" }] },
  { name: "a new sitting is opened under changed questions", expect: [/are REFUSED/], patches: [{ file: "ai-oneshot.mjs", from: "  if (compose(ctx, was.max).promptHash !== was.promptHash) throw new Refused(\"the questions changed since", to: "  if (false) throw new Refused(\"the questions changed since" }] },
  { name: "a second sitting in the same month", expect: [/no second folder/], patches: [{ file: "ai-oneshot.mjs", from: "const SITTING_DAYS = 20;", to: "const SITTING_DAYS = -1;" }] },
  { name: "low click-through counts automated showings", expect: [/raise no low click-through/], patches: [{ file: "measure.mjs", from: "      if (machine.has(r.keys[0])) continue;\n", to: "" }] },
  { name: "questions hold the rank moves again", expect: [/held: targets hold ranks/], patches: [{ file: "lib-question-marks.mjs", from: "rank: any(\"targets\"), ai:", to: "rank: any(\"targets\", \"questions\"), ai:" }] },
  { name: "a capture is compared with itself", expect: [/not compared with themselves/], patches: [{ file: "measure.mjs", from: "if (o.position.fetchedAt && o.position.fetchedAt === r.position.fetchedAt &&", to: "if (false &&" }] },
  { name: "an old Search Console read is compared", expect: [/a place from last month's own read/], patches: [{ file: "measure.mjs", from: "if (o.position.fetchedAt && o.position.fetchedAt ===", to: "if (r.source !== \"search-console\" && o.position.fetchedAt && o.position.fetchedAt ===" }] },
  { name: "an old Search Console read is not said", expect: [/newest read older than last month/], patches: [{ file: "lib-loop-needs.mjs", from: "return day && day <= previousDate ?", to: "return false ?" }] },
  { name: "a full run reuses the monthly snapshot", expect: [/a full run sees that it is missing/], patches: [{ file: "live-target.mjs", from: "if (last && !noLab && ", to: "if (last && " }] },
  { name: "last month's map grid is told again", expect: [/same map grids/], patches: [{ file: "measure.mjs", from: "if (lastGrid && grids.cur && grids.curDay <= lastGrid)", to: "if (false)" }] },
  { name: "no real moves with unknown questions", expect: [/never says "no real moves" alone/], patches: [{ file: "measure.mjs", from: "notSure(diff.questions?.changed, diff.questions?.unknown) ?", to: "false ?" }] },
  { name: "iterate says none lost with unknown questions", expect: [/iterate never says/], patches: [{ file: "iterate.mjs", from: "(notSure(changed, unknown) ?", to: "(false ?" }] },
  { name: "iterate does not say what was not read", expect: [/iterate says so too/], patches: [{ file: "iterate.mjs", from: "if (notReadLine(notRead)) L.push", to: "if (false) L.push" }] },
  { name: "the same prompt answer is compared", expect: [/prompt answer of the same day/], patches: [{ file: "measure.mjs", from: "if (sawA && sawB && a.at && a.at === b.at && a.named === b.named && a.cited === b.cited && a.pageCited === b.pageCited)", to: "if (false)" }] },
  { name: "a monthly run may ask Edge", expect: [/no Edge is asked/], patches: [{ file: "snapshot-site.mjs", from: "!(neverBrowser && p.endsWith(\"-edge\"))", to: "true" }] },
  { name: "a monthly run takes a lab pass", expect: [/no lab pass/], patches: [{ file: "snapshot-site.mjs", from: "const useBrowser = !neverBrowser && ", to: "const useBrowser = " }] },
  { name: "what the monthly run made makes steps stale", expect: [/only while its time/], patches: [{ file: "lib-pipeline.mjs", from: "if (!isMade(f) && (", to: "if ((" }] },
  { name: "a read in a folder named date plus a word is passed over", expect: [/date plus a word/], patches: [{ file: "lib-loop-needs.mjs", from: "/^\\d{4}-\\d{2}-\\d{2}/.test(x) && (!upTo", to: "/^\\d{4}-\\d{2}-\\d{2}$/.test(x) && (!upTo" }] },
];
process.exit(await main({ label: "MONTHLY", scenarios, MUTANTS, scriptsDir, argv }));
