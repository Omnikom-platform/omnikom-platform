// Usage: node test-checker-rules.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of checker-rules.mjs (AB-7, parts AU.D-6 and SS.B-4): the measurable rules of the audit program become causes.json, plan.json and REPORT.md with no model.
// Most cases hand the script an invented result of the rule program (io.audit, io.listRules) and an invented snapshot folder; ONE case runs the real audit() on a real
// fixture snapshot of tools/audit/fixtures (a copy of tools/audit sits beside a copy of the skill, as in the repository); ONE runs the real report-live.mjs on the files
// the script wrote. No network (netguard-import.mjs refuses every non-local request), no browser, no model. Mutants: a patch to a copy of the scripts folder must turn the named case red.
import fs from "node:fs";
import zlib from "node:zlib";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, runner, mkTmp, rmTmp, W as writeFile } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const SKILL = path.resolve(here, "..");
const REPO = path.resolve(SKILL, "..", "..");
const KEYS = ["id", "severity", "rules", "fixAt", "problem", "fix", "pages", "findings", "scripts"];
const BASE_ENV = { GSC_TOKEN_FILE: "", GSC_SERVICE_ACCOUNT_FILE: "", GSC_SERVICE_ACCOUNT_JSON_B64: "", GOOGLE_SERVICE_ACCOUNT_JSON: "" };
const rd = (p) => { try { return fs.readFileSync(p, "utf8"); } catch { return null; } };
const rj = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };

// the invented rule program: nine rules; the findings are in an order that is NOT the order of the answer
const RULES = [["AAA-001", "P0"], ["BBB-002", "P1"], ["CCC-003", "P2"], ["DDD-004", "W"], ["EEE-005", "P1"], ["FFF-006", "P0"], ["GGG-007", "P1"], ["HHH-008", "P1"], ["III-009", "P1"]];
const LIST = RULES.map(([id, severity]) => ({ id, severity, source: "invented", notCovered: [] }));
const f = (rule, page, line, what, status) => ({ rule, page, line, what, status });
const FINDINGS = [
  f("CCC-003", "/a", 9, "c nine", "FAIL"), f("EEE-005", "/a", 0, "e skipped", "SKIP"), f("III-009", "/a", 4, "i four", "WARN"), f("AAA-001", "/a", 3, "alpha broke", "FAIL"),
  f("FFF-006", "/b", 2, "f info", "INFO"), f("HHH-008", "/a", 1, "h one", "FAIL"), f("GGG-007", "/a", 5, "g five", "FAIL"), f("BBB-002", undefined, undefined, "site wide", "WARN"),
  f("AAA-001", "/b", 7, "alpha again", "FAIL"), f("CCC-003", "/a", 10, "c ten", "FAIL"), f("HHH-008", "/a", 2, "h two", "WARN"), f("DDD-004", "/a", 1, "d one", "WARN"),
  f("AAA-001", "/a", 3, "alpha broke", "WARN"), f("CCC-003", "/b", 1, "c b", "FAIL"), f("HHH-008", "/a", 3, "h three", "FAIL"), f("GGG-007", "/b", 6, "g six", "FAIL"), f("EEE-005", "/b", 0, "e skipped too", "SKIP"),
];
const KEPT = FINDINGS.filter((x) => x.status === "FAIL" || x.status === "WARN").length;
const invented = (findings) => ({ audit: () => ({ dir: "x", mode: "snapshot", pages: ["/a", "/b"], rules: LIST.map(({ id, severity, source }) => ({ id, severity, source })), findings, lines: [], pass: false, exit: 1 }), listRules: () => LIST });
const EXPECT = [   // what the invented result must give, in order
  { id: "C01", severity: "critical", rules: ["AAA-001"], problem: "AAA-001: alpha broke (and 1 more)", fix: "Meet AAA-001: Alpha must hold", pages: 2, findings: ["AAA-001@/a#3", "AAA-001@/b#7"] },
  { id: "C02", severity: "high", rules: ["GGG-007"], problem: "GGG-007: g five (and 1 more)", fix: "Meet GGG-007: Golf rule text", pages: 2, findings: ["GGG-007@/a#5", "GGG-007@/b#6"] },
  { id: "C03", severity: "high", rules: ["HHH-008"], problem: "HHH-008: h one (and 2 more)", fix: "Meet HHH-008: Hotel text", pages: 1, findings: ["HHH-008@/a#1", "HHH-008@/a#2", "HHH-008@/a#3"] },
  { id: "C04", severity: "high", rules: ["BBB-002"], problem: "BBB-002: site wide", fix: "Meet BBB-002: Bravo text", pages: 1, findings: ["BBB-002@site"] },
  { id: "C05", severity: "high", rules: ["III-009"], problem: "III-009: i four", fix: "Meet III-009", pages: 1, findings: ["III-009@/a#4"] },
  { id: "C06", severity: "medium", rules: ["CCC-003"], problem: "CCC-003: c nine (and 2 more)", fix: "Meet CCC-003: Charlie text", pages: 2, findings: ["CCC-003@/a#9", "CCC-003@/a#10", "CCC-003@/b#1"] },
  { id: "C07", severity: "low", rules: ["DDD-004"], problem: "DDD-004: d one", fix: "Meet DDD-004", pages: 1, findings: ["DDD-004@/a#1"] },
];

async function scenarios(dir) {
  const results = [], check = checker(results);
  const root = mkTmp("checkerrules");
  try {
    // the repository's shape: <repo>/skills/<skill>/{scripts,checklist} and <repo>/tools/audit (without its fixtures)
    const repo = path.join(root, "repo"), skill = path.join(repo, "skills", "programmatic-enterprise-web-performance");
    fs.cpSync(dir, path.join(skill, "scripts"), { recursive: true });
    fs.mkdirSync(path.join(skill, "schemas"), { recursive: true }); fs.copyFileSync(path.join(SKILL, "schemas", "engine-parts.json"), path.join(skill, "schemas", "engine-parts.json"));   // lib-position.mjs imports ../schemas/engine-parts.json: the copy carries it
    fs.cpSync(path.join(SKILL, "checklist"), path.join(skill, "checklist"), { recursive: true });
    fs.mkdirSync(path.join(skill, "rules"), { recursive: true }); fs.copyFileSync(path.join(SKILL, "rules", "schema-subtypes.json"), path.join(skill, "rules", "schema-subtypes.json"));
    fs.cpSync(path.join(REPO, "tools", "audit"), path.join(repo, "tools", "audit"), { recursive: true, filter: (s) => !/[\\/](fixtures|test|proof)([\\/]|$)/.test(path.relative(path.join(REPO, "tools", "audit"), s)) });
    // a small skill of our own for the invented cases: a checklist of three kinds of line and an index that says 12 rules (AB-17: a checklist whose index
    // disagrees with its lines is BROKEN, so the 12 are real lines: the five below and seven that no invented rule uses)
    const small = path.join(root, "small");
    writeFile(path.join(small, "checklist", "INDEX.md"), "# Checklist index (shipgate spec 8.0.0, 12 rules)\n\n- one: 12 rules\n");
    writeFile(path.join(small, "checklist", "one.md"), "# One\n\n- AAA-001 P0 [http] Alpha must hold\n- BBB-002 P1 [html, http] Bravo text\n- CCC-003 P2 [cfg] Charlie text\n- GGG-007 P1 (part `x` W) [html] Golf rule text\n- HHH-008 P0\u2020 [db] Hotel text\n" + "ABC".split("").map((x, i) => "- ZZ" + x + "-00" + (i + 1) + " P2 [x] Filler " + x + "\n").join("") + "- ZZD-004 P2 [x] Filler D\n- ZZE-005 P2 [x] Filler E\n- ZZF-006 P2 [x] Filler F\n- ZZG-007 P2 [x] Filler G\n");
    const home = path.join(root, "home"); fs.mkdirSync(home, { recursive: true });
    const exec = runner(path.join(skill, "scripts"), home, path.join(root, "net.log"));
    let n = 0;
    check("0: checker-rules.mjs exists next to the other scripts", fs.existsSync(path.join(dir, "checker-rules.mjs")), "the script is not there yet");
    let lib = null;
    try { lib = await import(pathToFileURL(path.join(skill, "scripts", "checker-rules.mjs")).href + "?" + Math.random()); }
    catch (e) { check("0: checker-rules.mjs loads", false, e.message); }
    const chk = lib && lib.checkerRules ? lib.checkerRules : async () => ({ code: -1, line: "no checkerRules export" });

    // a run folder with a complete invented snapshot (latestComplete wants finishedAt and one page)
    const host = () => "r" + ++n + ".example";
    const mkRun = (h, { snapshot = true } = {}) => {
      const data = path.join(root, "data" + n), base = path.join(data, "site-checks", h);
      if (snapshot) writeFile(path.join(base, "snapshots", "2026-10-24", "_site.json"), { finishedAt: "2026-10-24T10:00:00Z", stoppedEarly: null, pages: [{ url: "https://" + h + "/", slug: "home", status: 200 }] });
      return { data, base, url: "https://" + h + "/", out: path.join(base, "work", "checker", ".checks") };
    };
    const go = (r, io) => chk(["https://" + path.basename(r.base) + "/", "--cwd", r.data], { skillDir: small, ...io });
    const names = (r) => (fs.existsSync(r.out) ? fs.readdirSync(r.out).sort().join() : "");

    // 1. the invented result: four rules with findings of every status
    const r1 = mkRun(host()), x1 = await go(r1, invented(FINDINGS)), c1 = rj(path.join(r1.out, "causes.json"));
    check("1: exit 0 and a list in causes.json", x1.code === 0 && Array.isArray(c1), x1.code + " " + x1.line);
    check("1: exactly the rules with a FAIL or a WARN are causes (a SKIP, an INFO and a rule with no finding are not)", c1 && c1.map((c) => c.rules[0]).sort().join() === "AAA-001,BBB-002,CCC-003,DDD-004,GGG-007,HHH-008,III-009", JSON.stringify(c1 && c1.map((c) => c.rules)));
    check("1: each entry has exactly the 9 keys of merge.mjs, in order, with the right types", c1 && c1.length === 7 && c1.every((c) => Object.keys(c).join() === KEYS.join() && typeof c.id === "string" && typeof c.severity === "string" && Array.isArray(c.rules) && c.rules.length === 1
      && JSON.stringify(c.fixAt) === '["platform"]' && typeof c.problem === "string" && typeof c.fix === "string" && Number.isInteger(c.pages) && Array.isArray(c.findings) && c.findings.every((x) => typeof x === "string") && JSON.stringify(c.scripts) === "[]"), JSON.stringify(c1 && c1[0]));
    check("1: severity by the table (P0 critical, P1 high, P2 medium, W low)", c1 && EXPECT.every((e, i) => c1[i] && c1[i].severity === e.severity), JSON.stringify(c1 && c1.map((c) => [c.rules[0], c.severity])));
    check("1: pages are the distinct pages of the kept findings (a finding with no page is the page 'site'), never one per finding", c1 && EXPECT.every((e, i) => c1[i] && c1[i].pages === e.pages), JSON.stringify(c1 && c1.map((c) => [c.rules[0], c.pages])));
    check("1: finding ids are rule@page#line (no line: rule@page; no page: rule@site), a duplicate kept once", c1 && EXPECT.every((e, i) => c1[i] && JSON.stringify(c1[i].findings) === JSON.stringify(e.findings)), JSON.stringify(c1 && c1.map((c) => c.findings)));
    check("1: the order is severity, then pages (most first), then findings (most first), then rule id; the ids are C01, C02, ... in that order", c1 && EXPECT.every((e, i) => c1[i] && c1[i].id === e.id && c1[i].rules[0] === e.rules[0]), JSON.stringify(c1 && c1.map((c) => [c.id, c.rules[0]])));
    check("1: problem is '<rule>: <the first finding's what>' and ' (and <n> more)' when there are more", c1 && EXPECT.every((e, i) => c1[i] && c1[i].problem === e.problem), JSON.stringify(c1 && c1.map((c) => c.problem)));
    check("1: fix names the rule and gives the checklist's own text, and with no checklist line it is only 'Meet <rule>'", c1 && EXPECT.every((e, i) => c1[i] && c1[i].fix === e.fix), JSON.stringify(c1 && c1.map((c) => c.fix)));

    // 2. plan.json, REPORT.md and the last line
    const p2 = rj(path.join(r1.out, "plan.json")), md = rd(path.join(r1.out, "REPORT.md")) || "", ml = md.split(/\r?\n/).filter((l, i, a) => l !== "" || i < a.length - 1);
    check("2: only causes.json, plan.json, REPORT.md and the ledger (LEDGER.md, ledger.json) are written there", names(r1) === "LEDGER.md,REPORT.md,causes.json,ledger.json,plan.json", names(r1));
    check("2: plan.json is the small plan of choice 6 (createdAt now, snapshot true, engine with rulesRun 9, rulesInChecklist 12, pages 2, empty slices, skipped and families)", p2 && Object.keys(p2).join() === "createdAt,snapshot,engine,slices,skipped,families" && Math.abs(Date.now() - Date.parse(p2.createdAt)) < 120000 && p2.snapshot === true
      && JSON.stringify(p2.engine) === '{"rulesRun":9,"rulesInChecklist":12,"pages":2}' && JSON.stringify(p2.slices) === "[]" && JSON.stringify(p2.skipped) === "{}" && JSON.stringify(p2.families) === "[]", JSON.stringify(p2));
    check("2: REPORT.md first line says it was written by program from 9 of 12 rules, then one line per cause with id, severity, rule, pages and problem", ml.length === 8 && /written by program from 9 of 12 rules/.test(ml[0]) && EXPECT.every((e, i) => [e.id, e.severity, e.rules[0], e.pages + " page", e.problem].every((s) => ml[i + 1] && ml[i + 1].includes(s))), md);
    check("2: the last line says causes, kept findings, and 9 of 12 rules checked by program (never that the whole checklist was checked)", x1.line === "CHECKER: 7 causes from " + KEPT + " findings, 9 of 12 rules checked by program", x1.line);

    // 3. no finding at all
    const r3 = mkRun(host()), x3 = await go(r3, invented(FINDINGS.filter((x) => x.status === "SKIP")));
    check("3: no finding that is a defect: exit 0, causes.json is [], the last line says 0 causes from 0 findings", x3.code === 0 && rd(path.join(r3.out, "causes.json")).trim() === "[]" && x3.line === "CHECKER: 0 causes from 0 findings, 9 of 12 rules checked by program", x3.code + " " + x3.line);

    // 4. nothing to judge, a program that fails
    const r4 = mkRun(host(), { snapshot: false }), x4 = await go(r4, invented(FINDINGS));
    check("4: no snapshot: exit 3, the BLOCKED line with the folder and what unblocks, nothing written", x4.code === 3 && x4.line === "BLOCKED: there is no snapshot of this site (" + r4.base.replace(/\\/g, "/") + "/snapshots) | unblocks: run the snapshot step first" && !fs.existsSync(path.join(r4.base, "work")), x4.code + " " + x4.line);
    const r5 = mkRun(host()); writeFile(path.join(r5.out, "causes.json"), "OLD RESULT");
    const x5 = await go(r5, { audit: () => { throw new Error("boom"); }, listRules: () => LIST });
    check("4: the program throws: exit 3, the BLOCKED line with its message, an older causes.json untouched, no other file", x5.code === 3 && x5.line === "BLOCKED: the rule program failed (boom) | unblocks: node tools/audit/run.mjs --help" && rd(path.join(r5.out, "causes.json")) === "OLD RESULT" && names(r5) === "causes.json", x5.code + " " + x5.line + " " + names(r5));
    const u = await exec("checker-rules.mjs", []);
    check("4: no key: exit 2 and the usage line", u.code === 2 && /usage: node checker-rules\.mjs <url or profile:slug> \[--cwd DIR\]/.test(u.out), u.code + " " + u.out);

    // 5. the REAL rule program on real fixture snapshots, the real script as a child process (no invented part)
    const real = await import(pathToFileURL(path.join(repo, "tools", "audit", "index.mjs")).href), ids = new Set(real.listRules().map((x) => x.id));
    const idx = /shipgate spec [\d.]+, (\d+) rules/.exec(rd(path.join(SKILL, "checklist", "INDEX.md")) || "");
    const r6 = mkRun("fixture-bad.example"); fs.rmSync(path.join(r6.base, "snapshots"), { recursive: true });
    fs.cpSync(path.join(REPO, "tools", "audit", "fixtures", "snapshot-bad-MET-003"), path.join(r6.base, "snapshots", "2026-10-30"), { recursive: true });
    const x6 = await exec("checker-rules.mjs", ["https://fixture-bad.example/", "--cwd", r6.data]), c6 = rj(path.join(r6.out, "causes.json")), last6 = x6.out.trim().split(/\r?\n/).pop();
    check("5: the real program on a real fixture snapshot: exit 0, at least one cause, every rule one of listRules()'s ids, every severity one of the four words", x6.code === 0 && Array.isArray(c6) && c6.length >= 1 && c6.every((c) => c.rules.every((r) => ids.has(r)) && ["critical", "high", "medium", "low"].includes(c.severity)), x6.out + JSON.stringify(c6));
    check("5: the real fixture's own FAIL (MET-003) is a cause with its finding id, and the last line counts the program's rules against the checklist's", c6 && c6.some((c) => c.rules[0] === "MET-003" && c.findings.every((x) => /^MET-003@\/\S*#\d+$/.test(x))) && idx && last6 === "CHECKER: " + c6.length + " causes from " + c6.reduce((s, c) => s + c.findings.length, 0) + " findings, " + ids.size + " of " + idx[1] + " rules checked by program", last6);
    const r7 = mkRun("fixture-good.example"); fs.rmSync(path.join(r7.base, "snapshots"), { recursive: true });
    fs.cpSync(path.join(REPO, "tools", "audit", "fixtures", "snapshot-good"), path.join(r7.base, "snapshots", "2026-10-30"), { recursive: true });
    const x7 = await exec("checker-rules.mjs", ["https://fixture-good.example/", "--cwd", r7.data]);
    check("5: the real program on the good fixture snapshot: exit 0 and causes.json is []", x7.code === 0 && (rd(path.join(r7.out, "causes.json")) || "").trim() === "[]", x7.out);
    const tools = path.join(repo, "tools"), away = path.join(repo, "tools-away");
    fs.renameSync(tools, away);
    const x8 = await exec("checker-rules.mjs", ["https://fixture-bad.example/", "--cwd", r6.data]); fs.renameSync(away, tools);
    check("5: the skill linked outside the repository (no tools/audit): exit 3 and a BLOCKED line that says the rule program is not there", x8.code === 3 && /^BLOCKED: the rule program is not here \(.*index\.mjs\) \| unblocks: /m.test(x8.out), x8.code + " " + x8.out);

    // 6. the REAL report-live.mjs reads what the script wrote
    const mkWorld = (h) => {
      const data = path.join(root, "world-" + h), base = path.join(data, "site-checks", h), sd = path.join(base, "snapshots", "2026-10-24");
      writeFile(path.join(sd, "_site.json"), { finishedAt: "2026-10-24T10:00:00Z", runs: 1, stoppedEarly: null, machineLoad: null, pages: [{ url: "https://" + h + "/", slug: "home", status: 200 }] });
      writeFile(path.join(sd, "site/robots.json"), { status: 200, groups: [{ agents: ["*"], rules: [] }] });
      writeFile(path.join(sd, "site/sitemaps.json"), { urlCount: 3 });
      writeFile(path.join(sd, "site/probes.json"), { notFound: { finalStatus: 404 } });
      writeFile(path.join(sd, "pages", "home", "browser-mobile.json"), { url: "https://" + h + "/", measuredAt: "2026-10-24T10:00:00Z", vitals: { lcpMs: 1500, cls: 0.01, tbtMs: 100 }, totals: { bytes: 1024000, requests: 20 }, page: { canonical: "https://" + h + "/", metaDescription: "d", h1Count: 1, structuredData: [{ ok: true, types: ["WebPage"] }], og: { "og:title": "t" }, robotsMeta: [] } });
      writeFile(path.join(sd, "pages", "home", "response.json"), { headers: {} });
      return { data, base, sd, pewp: path.join(base, ".pewp"), url: "https://" + h + "/", wk: path.join(base, "work", "checker", ".checks"), host: h };
    };
    const rep = (w) => exec("report-live.mjs", [w.url, "--cwd", w.data, "--snapshot", w.sd, "--checks", w.wk], { env: BASE_ENV });
    const w6 = mkWorld("world6.example"), y6 = await chk([w6.url, "--cwd", w6.data], { skillDir: skill, ...invented(FINDINGS) });
    const plan6 = rj(path.join(w6.wk, "plan.json")), rep6 = await rep(w6), md6 = rd(path.join(w6.pewp, "report.md")) || "", js6 = (rd(path.join(w6.pewp, "report.json")) || "").replace(/"writtenAt": "[^"]*"/, '"writtenAt": "W"'), rc6 = (() => { try { return JSON.parse(js6).questions[0].facts.rootCauses; } catch { return null; } })();
    check("6: report-live reads the script's files: exit 0, no BLOCKED line, the causes counted by severity (1 critical, 4 high, 1 medium, 1 low)", y6.code === 0 && rep6.code === 0 && !/^BLOCKED:/m.test(rep6.out) && rc6 && JSON.stringify(rc6.value) === '{"total":7,"critical":1,"high":4,"medium":1,"low":1}' && /cache\/|work\/checker\/\.checks\/causes\.json/.test(rc6.cacheFile), JSON.stringify(rc6));
    const said = plan6 ? plan6.engine.rulesRun + " of " + plan6.engine.rulesInChecklist + " rules, checked by program" : "?";
    check("6: with an engine in plan.json the report says '<rulesRun> of <rulesInChecklist> rules, checked by program' where it said the checklist's count (the sentence and the source of the figure)", plan6 && plan6.engine.rulesRun === 9 && plan6.engine.rulesInChecklist === Number(/(\d+) rules/.exec(rd(path.join(SKILL, "checklist", "INDEX.md")))[1])
      && md6.includes("- The checklist (" + said + ") found 7 root causes: 1 critical, 4 high, 1 medium, 1 low") && rc6 && rc6.source === "the checker's root causes (" + said + ")" && !/shipgate spec/.test(md6.split("## 2.")[0]), said + " | " + md6.split("\n").filter((l) => /The checklist/.test(l)).join(" / ") + " | " + (rc6 && rc6.source));
    // the same world, no engine key: everything is as before (the old words), and nothing else moved
    const pewpKeep = (fs.existsSync(w6.pewp) ? fs.readdirSync(w6.pewp) : []).filter((x) => /^report/.test(x)); for (const x of pewpKeep) fs.rmSync(path.join(w6.pewp, x), { force: true });
    writeFile(path.join(w6.wk, "plan.json"), { createdAt: plan6 ? plan6.createdAt : "x", snapshot: true, slices: [], skipped: {}, families: [] });
    const repB = await rep(w6), mdB = rd(path.join(w6.pewp, "report.md")) || "", jsB = (rd(path.join(w6.pewp, "report.json")) || "").replace(/"writtenAt": "[^"]*"/, '"writtenAt": "W"'), old = "RULES_OLD";
    const oldWords = (() => { const m = /shipgate spec ([\d.]+), (\d+) rules/.exec(rd(path.join(SKILL, "checklist", "INDEX.md")) || ""); return m ? m[2] + " rules, shipgate spec " + m[1] : "?"; })();
    check("6: with a plan.json that has no engine key, report.md and report.json are byte for byte the engine run's with the old words (the checklist's own count) in place of the new ones", repB.code === 0 && mdB.length > 500 && mdB === md6.split(said).join(oldWords) && jsB === js6.split(said).join(oldWords) && mdB.includes("- The checklist (" + oldWords + ") found 7 root causes"), (() => { const a = jsB, b = js6.split(said).join(oldWords); let i = 0; while (i < a.length && a[i] === b[i]) i++; return repB.code + " first json difference at " + i + ": " + a.slice(Math.max(0, i - 60), i + 80) + " <> " + b.slice(Math.max(0, i - 60), i + 80); })());
    // 8. VE-4: a local business and its schema (LOC-005 no local type, LOC-006 no address, LOC-007 a Person with no sameAs). The profile is {pewp}/approved/business.json;
    // the pages are a SYNTHETIC snapshot (no client name or text) read by the real tools/audit/lib/site.mjs; the other rules are the invented program (nothing to say).
    const realSite = await import(pathToFileURL(path.join(repo, "tools", "audit", "lib", "site.mjs")).href);
    const ldPage = (blocks) => "<!doctype html><html lang=\"en\"><head><title>Example page</title>" + blocks.map((b) => "<script type=\"application/ld+json\">" + JSON.stringify(b) + "</script>").join("") + "</head><body><h1>Example</h1></body></html>";
    const LOCAL = { name: "Example Realty Test", kind: "real-estate-agent", industry: "real-estate-agent", locations: [{ name: "Springfield, ZZ", serviceArea: ["Shelbyville, ZZ"] }] };
    // pagesBy: { "/": [node, ...], "/about": [...] } (one JSON-LD block per page, an @graph of the nodes); profile: the object, or null for no profile
    const mkLocal = (pagesBy, profile) => {
      const h = host(), r = mkRun(h); fs.rmSync(path.join(r.base, "snapshots"), { recursive: true });
      const snap = path.join(r.base, "snapshots", "2026-11-28"), recs = [];
      for (const [p, nodes] of Object.entries(pagesBy)) {
        const slug = p === "/" ? "home" : p.replace(/^\/|\/$/g, "").replace(/\//g, "__"), url = "https://" + h + p;
        fs.mkdirSync(path.join(snap, "pages", slug), { recursive: true });
        fs.writeFileSync(path.join(snap, "pages", slug, "raw.html.gz"), zlib.gzipSync(ldPage(nodes.length ? [{ "@context": "https://schema.org", "@graph": nodes }] : [])));
        writeFile(path.join(snap, "pages", slug, "response.json"), { url, finalUrl: url, status: 200, chain: [{ url, status: 200, ttfbMs: 100 }], headers: {} });
        recs.push({ url, slug, status: 200 });
      }
      writeFile(path.join(snap, "_site.json"), { url: "https://" + h + "/", finishedAt: "2026-11-28T10:00:00Z", stoppedEarly: null, pages: recs });
      if (profile) writeFile(path.join(r.base, ".pewp", "approved", "business.json"), profile);
      return r;
    };
    const goLocal = (r) => go(r, { ...invented([]), loadSite: realSite.loadSite });
    const locOf = (r, rule) => { const cs = rj(path.join(r.out, "causes.json")) || []; return cs.filter((c) => c.rules[0] === rule); };
    const plan8 = (r) => rj(path.join(r.out, "plan.json"));
    const ADDR = { "@type": "PostalAddress", streetAddress: "1 Example Way", addressLocality: "Springfield", addressRegion: "ZZ", postalCode: "00000" };
    const ORG = { "@type": "Organization", "@id": "https://x.example/#organization", name: "Example Realty Test" };
    const LINKED = { "@type": "Person", name: "Sam Linked", sameAs: ["https://profiles.example/sam-linked"] };

    // L1: a local business whose pages carry no LocalBusiness-family node
    const rL1 = mkLocal({ "/": [ORG, LINKED], "/about": [{ "@type": "WebPage", name: "About" }] }, LOCAL), xL1 = await goLocal(rL1), l1 = locOf(rL1, "LOC-005");
    check("L1: a known local business with no LocalBusiness-family node is ONE finding LOC-005 (high), site wide", xL1.code === 0 && l1.length === 1 && l1[0].severity === "high" && JSON.stringify(l1[0].findings) === '["LOC-005@site"]', xL1.code + " " + xL1.line + " " + JSON.stringify(l1));
    check("L1: the finding names the expected type (RealEstateAgent) and the pages read (/ and /about)", l1.length === 1 && l1[0].problem.includes("RealEstateAgent") && l1[0].problem.includes("/about") && /2 pages/.test(l1[0].problem), JSON.stringify(l1.map((c) => c.problem)));
    check("L1: with no local node there is nothing to judge for LOC-006, and the Person has sameAs: no LOC-006, no LOC-007", locOf(rL1, "LOC-006").length === 0 && locOf(rL1, "LOC-007").length === 0, JSON.stringify(rj(path.join(rL1.out, "causes.json"))));
    check("L1: plan.json counts the program's 9 rules and the 3 local ones: rulesRun 12", plan8(rL1) && plan8(rL1).engine.rulesRun === 12, JSON.stringify(plan8(rL1)));

    // L2: a local node with no address (areaServed given), and one whose address has a locality but no region
    const noAddr = { "@type": "RealEstateAgent", "@id": "https://x.example/#organization", name: "Example Realty Test", url: "https://x.example/", areaServed: ["Springfield", "Shelbyville"] };
    const rL2 = mkLocal({ "/": [noAddr, LINKED], "/about": [{ ...noAddr, areaServed: undefined, address: { "@type": "PostalAddress", addressLocality: "Springfield" } }] }, LOCAL), xL2 = await goLocal(rL2), l2 = locOf(rL2, "LOC-006");
    check("L2: a local node with no PostalAddress (locality and region) is LOC-006 (high), one finding per page", xL2.code === 0 && l2.length === 1 && l2[0].severity === "high" && l2[0].findings.length === 2 && l2[0].findings.every((f) => /^LOC-006@\/(about\/)?#\d+$/.test(f)), xL2.line + " " + JSON.stringify(l2));
    check("L2: when the node gives areaServed the finding says so, and it stays a finding", l2.length === 1 && /areaServed/.test(l2[0].problem) && /no address/i.test(l2[0].problem), JSON.stringify(l2.map((c) => c.problem)));
    check("L2: a node of the family is found, so LOC-005 is not raised", locOf(rL2, "LOC-005").length === 0, JSON.stringify(rj(path.join(rL2.out, "causes.json"))));

    // L3: a Person with no sameAs is a low finding naming the person; a Person with sameAs and a site with no Person are not
    const rL3 = mkLocal({ "/": [{ ...noAddr, areaServed: undefined, address: ADDR }, { "@type": "Person", name: "Pat Unlinked", sameAs: [] }, LINKED] }, LOCAL), xL3 = await goLocal(rL3), l3 = locOf(rL3, "LOC-007");
    check("L3: a Person with an empty sameAs is LOC-007 (low) and the text names the person; the Person with sameAs is not named", xL3.code === 0 && l3.length === 1 && l3[0].severity === "low" && l3[0].problem.includes("Pat Unlinked") && !l3[0].problem.includes("Sam Linked") && l3[0].findings.length === 1, xL3.line + " " + JSON.stringify(l3));
    const rL3b = mkLocal({ "/": [{ ...noAddr, areaServed: undefined, address: ADDR }] }, LOCAL); await goLocal(rL3b);
    check("L3: a local site with no Person node at all has no LOC-007", locOf(rL3b, "LOC-007").length === 0, JSON.stringify(rj(path.join(rL3b.out, "causes.json"))));

    // the clean twin: a local type, a full address, a Person with sameAs
    const rT = mkLocal({ "/": [{ ...noAddr, areaServed: undefined, address: ADDR }, LINKED], "/about": [{ "@type": "WebPage", name: "About" }] }, LOCAL), xT = await goLocal(rT);
    check("L1-L3 twin: the clean twin has no LOC cause and causes.json is []", xT.code === 0 && (rd(path.join(rT.out, "causes.json")) || "").trim() === "[]", xT.line + " " + rd(path.join(rT.out, "causes.json")));

    // R1 (VE-4 ruling 3): a node whose only keys are @id (and @type) points at another node: it is not an entity. The full nodes are judged once; a reference to nothing says nothing.
    const full = { ...noAddr, "@id": "https://x.example/#lb", areaServed: undefined, address: ADDR }, ref = (type, id) => ({ "@type": type, "@id": id });
    const rR1 = mkLocal({ "/": [ref("RealEstateAgent", "https://x.example/#lb"), ref("Person", "https://x.example/#p"), { "@type": "Person", "@id": "https://x.example/#q" }], "/about": [full, { ...LINKED, "@id": "https://x.example/#p" }, { ...LINKED, "@id": "https://x.example/#q" }] }, LOCAL), xR1 = await goLocal(rR1);
    check("R1: a LocalBusiness reference and a Person reference beside the full nodes (address, sameAs) raise no LOC-005, LOC-006 or LOC-007", xR1.code === 0 && (rd(path.join(rR1.out, "causes.json")) || "").trim() === "[]", xR1.line + " " + rd(path.join(rR1.out, "causes.json")));
    const rR2 = mkLocal({ "/": [full, ref("RealEstateAgent", "https://x.example/#ghost"), ref("Person", "https://x.example/#ghost-person")] }, LOCAL), xR2 = await goLocal(rR2);
    check("R1: a reference that resolves to nothing raises no LOC-006 and no LOC-007", xR2.code === 0 && locOf(rR2, "LOC-006").length === 0 && locOf(rR2, "LOC-007").length === 0, xR2.line + " " + rd(path.join(rR2.out, "causes.json")));
    const rR3 = mkLocal({ "/": [ref("RealEstateAgent", "https://x.example/#lb")] }, LOCAL), xR3 = await goLocal(rR3);
    check("R1: a local-type reference alone is not an entity: LOC-005 is raised, LOC-006 is not", xR3.code === 0 && locOf(rR3, "LOC-005").length === 1 && locOf(rR3, "LOC-006").length === 0, xR3.line + " " + rd(path.join(rR3.out, "causes.json")));
    const rR4 = mkLocal({ "/": [{ ...full, address: undefined }, { "@type": "Person", "@id": "https://x.example/#p", name: "Pat Unlinked" }] }, LOCAL), xR4 = await goLocal(rR4);
    check("R1: a full node with an @id but with other keys is still judged (no address, a Person with a name and no sameAs)", xR4.code === 0 && locOf(rR4, "LOC-006").length === 1 && locOf(rR4, "LOC-007").length === 1, xR4.line + " " + rd(path.join(rR4.out, "causes.json")));

    // L4: a site not known to be local gets none of the three, whatever its pages hold
    const bare = { "/": [ORG, { "@type": "Person", name: "Pat Unlinked" }], "/about": [] };
    const rN1 = mkLocal(bare, null), xN1 = await goLocal(rN1);
    const rN2 = mkLocal(bare, { ...LOCAL, kind: "editorial-media", industry: "editorial-media" }), xN2 = await goLocal(rN2);
    const rN3 = mkLocal(bare, { ...LOCAL, locations: [] }), xN3 = await goLocal(rN3);
    const none = (r) => ["LOC-005", "LOC-006", "LOC-007"].every((x) => locOf(r, x).length === 0);
    check("L4: no profile: none of the three, exit 0, rulesRun stays 9", xN1.code === 0 && none(rN1) && plan8(rN1).engine.rulesRun === 9, xN1.line + " " + JSON.stringify(rj(path.join(rN1.out, "causes.json"))));
    check("L4: a profile whose kind is not a local one (editorial-media): none of the three, rulesRun 9", xN2.code === 0 && none(rN2) && plan8(rN2).engine.rulesRun === 9, xN2.line + " " + JSON.stringify(rj(path.join(rN2.out, "causes.json"))));
    check("L4: a local kind with no place (locations is empty): not known to be local, none of the three", xN3.code === 0 && none(rN3) && plan8(rN3).engine.rulesRun === 9, xN3.line + " " + JSON.stringify(rj(path.join(rN3.out, "causes.json"))));

    // L5: the checklist entries (id, plain words, the search engine's own page with the date read), the counts true, and the whole chain with the real program and the real checklist
    const pack = rd(path.join(SKILL, "checklist", "search-engines.md")) || "", locLine = (id) => pack.split(/\r?\n/).find((l) => l.startsWith("- " + id + " ")) || "";
    check("L5: LOC-005, LOC-006 and LOC-007 are in checklist/search-engines.md, each with the page of Google Search Central it rests on and the date read", ["LOC-005", "LOC-006", "LOC-007"].every((id) => /^- LOC-00\d (P1|W) \[/.test(locLine(id)) && /developers\.google\.com\/search\/docs\/appearance\/structured-data\//.test(locLine(id)) && /read 2026-11-28/.test(locLine(id))), ["LOC-005", "LOC-006", "LOC-007"].map(locLine).join(" | "));
    const LL = await import(pathToFileURL(path.join(dir, "lib-ledger.mjs")).href + "?" + Math.random()), ckReal = LL.readChecklist(path.join(SKILL, "checklist"));
    check("L5: the checklist is not BROKEN (INDEX.md total and pack counts agree with the rule lines) and holds the three ids once each", !ckReal.broken && ["LOC-005", "LOC-006", "LOC-007"].every((id) => ckReal.rules.filter((x) => x.id === id).length === 1), JSON.stringify(ckReal.problems));
    const rE = mkLocal({ "/": [ORG], "/about": [{ "@type": "WebPage", name: "About" }] }, LOCAL), xE = await exec("checker-rules.mjs", ["https://" + path.basename(rE.base) + "/", "--cwd", rE.data]), cE = rj(path.join(rE.out, "causes.json")) || [], lastE = xE.out.trim().split(/\r?\n/).pop();
    check("L5: the real program, the real checklist and the real script on the synthetic local site: LOC-005 is a cause that carries the checklist's own sentence, the last line counts the three more rules", xE.code === 0 && cE.some((c) => c.rules[0] === "LOC-005" && c.fix.startsWith("Meet LOC-005: ") && /RealEstateAgent|LocalBusiness/.test(c.fix) === true) && idx && lastE.endsWith(", " + (ids.size + 3) + " of " + idx[1] + " rules checked by program"), xE.out.slice(-500));
    const ledE = rj(path.join(rE.out, "ledger.json")), rowOf = (id) => ledE && ledE.rows.find((x) => x.rule === id);
    check("L5: the ledger has a FAIL row for LOC-005 and a PASS row for LOC-006 and LOC-007 (nothing to judge is a pass of a local site)", ledE && rowOf("LOC-005") && rowOf("LOC-005").verdict === "FAIL" && rowOf("LOC-006") && rowOf("LOC-006").verdict === "PASS" && rowOf("LOC-007") && rowOf("LOC-007").verdict === "PASS", JSON.stringify([rowOf("LOC-005"), rowOf("LOC-006"), rowOf("LOC-007")]));
    const rE2 = mkLocal({ "/": [ORG] }, { ...LOCAL, kind: "editorial-media", industry: "editorial-media" }), xE2 = await exec("checker-rules.mjs", ["https://" + path.basename(rE2.base) + "/", "--cwd", rE2.data]), ledE2 = rj(path.join(rE2.out, "ledger.json")), r2 = (id) => ledE2 && ledE2.rows.find((x) => x.rule === id);
    check("L4: a site not known to be local: the ledger rows of the three say NOT CHECKED and why (not known to be a local business), never PASS", ledE2 && ["LOC-005", "LOC-006", "LOC-007"].every((id) => r2(id) && r2(id).verdict === "NOT CHECKED" && /not known to be a local business/.test(r2(id).evidence)), JSON.stringify([r2("LOC-005"), r2("LOC-006"), r2("LOC-007")]));
    const rR = mkLocal({ "/": [{ ...noAddr, areaServed: undefined, address: ADDR, review: { "@type": "Review", author: { "@type": "Person", name: "Reviewer One" } } }] }, LOCAL); await goLocal(rR);
    check("L3: a Person under review.author is a reviewer, not a person of the business: no LOC-007 for it", locOf(rR, "LOC-007").length === 0, JSON.stringify(rj(path.join(rR.out, "causes.json"))));
  } finally { rmTmp(root); }

  // 7. the real pipeline.json
  { const m = rj(path.join(SKILL, "pipeline.json")), L = await import(pathToFileURL(path.join(dir, "lib-pipeline.mjs")).href + "?" + Math.random());
    const st = m ? m.steps.find((s) => s.id === "checker") : null, rl = m ? m.steps.find((s) => s.id === "report-live") : null, v = m ? L.validateManifest(m, { skillDir: SKILL }) : { ok: false, problems: [{ detail: "no manifest" }] };
    check("7: the real pipeline.json is valid (validateManifest)", v.ok === true, v.problems.map(L.describe).join("; "));
    check("7: the checker step runs scripts/checker-rules.mjs with {key} --cwd {data}, needs no agent, is not heavy, 10 minutes, no hits; station, dependsOn, skipWhen, kind and maxAgeDays as before",
      st && st.script === "scripts/checker-rules.mjs" && JSON.stringify(st.args) === '["{key}","--cwd","{data}"]' && st.needsAi === false && st.heavy === false && st.timeoutMinutes === 10 && st.hits === "none" && st.station === "site" && JSON.stringify(st.skipWhen) === '["site-none"]'
      && JSON.stringify(st.dependsOn) === '["snapshot"]' && st.kind === "time-sensitive" && st.maxAgeDays === 7, JSON.stringify(st));
    check("7: the checker step's outputs and evidence are causes.json and REPORT.md (outputs also plan.json) under {work}/checker/.checks, and its words say by program, no model",
      st && JSON.stringify(st.outputs) === '["{work}/checker/.checks/causes.json","{work}/checker/.checks/REPORT.md","{work}/checker/.checks/plan.json"]' && JSON.stringify(st.evidence) === '["{work}/checker/.checks/causes.json"]' && /by program/.test(st.what) && /no model/.test(st.what) && !/coordinator|agent/i.test(st.what) && !("brief" in st && /coordinator/.test(st.brief)), JSON.stringify(st));
    check("7: report-live still comes after the checker and reads {work}/checker/.checks", rl && rl.dependsOn.includes("checker") && rl.args.includes("--checks") && rl.args[rl.args.indexOf("--checks") + 1] === "{work}/checker/.checks", JSON.stringify(rl && rl.args)); }
  return results;
}

const CR = "checker-rules.mjs", RL = "report-live.mjs";
const MUTANTS = [
  { name: "a WARN finding is dropped", patches: [{ file: CR, from: 'const DEFECT = new Set(["FAIL", "WARN"]);', to: 'const DEFECT = new Set(["FAIL"]);' }], expect: [/^1: exactly the rules with a FAIL or a WARN/] },
  { name: "a status that is no defect is kept", patches: [{ file: CR, from: "DEFECT.has(x.status)", to: "true" }], expect: [/^1: exactly the rules with a FAIL or a WARN/, /^3: no finding that is a defect/] },
  { name: "P0 is mapped to high", patches: [{ file: CR, from: 'P0: "critical"', to: 'P0: "high"' }], expect: [/^1: severity by the table/] },
  { name: "pages are counted per finding", patches: [{ file: CR, from: 'new Set(mine.map((x) => x.page || "site")).size', to: "mine.length" }], expect: [/^1: pages are the distinct pages/] },
  { name: "the ids do not follow the sort", patches: [{ file: CR, from: "b.pages - a.pages", to: "a.pages - b.pages" }], expect: [/^1: the order is severity/] },
  { name: "a fix sentence does not name the rule", patches: [{ file: CR, from: '"Meet " + rule + ": " + text', to: '"Meet: " + text' }], expect: [/^1: fix names the rule/] },
  { name: "causes.json is written when the program throws", patches: [{ file: CR, from: "catch (e) { throw new Stop(\"BLOCKED: the rule program failed", to: "catch (e) { fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(out + \"/causes.json\", \"[]\"); throw new Stop(\"BLOCKED: the rule program failed" }], expect: [/^4: the program throws/] },
  { name: "VE-4 L1: a local site with no local type is not told", patches: [{ file: CR, from: "if (!all.some((x) => x.nodes.some((n) => typesOf(n.node).some(isLocalType)))) {", to: "if (false) {" }], expect: [/^L1: a known local business/] },
  { name: "VE-4 L2: areaServed stands in for the address", patches: [{ file: CR, from: "types.some(isLocalType) && !okAddress(node.address)", to: "types.some(isLocalType) && !okAddress(node.address) && !node.areaServed" }], expect: [/^L2: a local node with no PostalAddress/] },
  { name: "VE-4 L3: a Person with no sameAs passes", patches: [{ file: CR, from: "![].concat(node.sameAs ?? []).some(text)", to: "false" }], expect: [/^L3: a Person with an empty sameAs/] },
  { name: "VE-4 R1: a bare reference is judged as an entity", patches: [{ file: CR, from: 'if (n["@type"] !== undefined && !isRef(n)) out.push', to: 'if (n["@type"] !== undefined) out.push' }], expect: [/^R1: a LocalBusiness reference and a Person reference/] },
  { name: "VE-4 L4: every profile counts as local", patches: [{ file: CR, from: 'const type = LOCAL_KIND[String(b.kind || "").trim()];', to: 'const type = LOCAL_KIND[String(b.kind || "").trim()] || "LocalBusiness";' }], expect: [/^L4: a profile whose kind is not a local one/] },
  { name: "report-live prints the whole checklist's count for a program run", patches: [{ file: RL, from: "engine = checkPlan?.engine &&", to: "engine = false &&" }], expect: [/^6: with an engine in plan\.json/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-checker-rules.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "CHECKER RULES", scenarios, MUTANTS, scriptsDir, argv: A }));
}
