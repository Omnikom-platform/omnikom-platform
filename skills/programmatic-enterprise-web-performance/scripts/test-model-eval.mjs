// Usage: node test-model-eval.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of model-eval.mjs: frozen eval cases are run through two models (3 runs each) and scored by program: right answer, tokens, seconds.
// Run on 4 INVENTED cases (kind A wall, B empty parse, C changed layout, and one with no answer.json), the real script as a child process,
// the claude command replaced by a stub script (env MODEL_EVAL_CMD); no model, no network. Mutants: a fault patched into a copy of the scripts
// must turn the named case red.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isMain } from "./lib-main.mjs";
import { mkTmp, rmTmp, checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);

const STUB = [
  'import fs from "node:fs";',
  'const a = process.argv.slice(2); const model = a[a.indexOf("--model") + 1];',
  'let inp = ""; process.stdin.on("data", (d) => { inp += d; });',
  'process.stdin.on("end", () => {',
  '  const m = (/CASE-(\\w+)/.exec(inp) || [])[1] || "X";',
  '  const dir = process.env.STUB_DIR; const cf = dir + "/count-" + m + "-" + model;',
  '  const n = (fs.existsSync(cf) ? Number(fs.readFileSync(cf, "utf8")) : 0) + 1; fs.writeFileSync(cf, String(n));',
  '  fs.appendFileSync(dir + "/calls.log", JSON.stringify({ m, model, n, args: a, stdin: inp }) + "\\n");',
  '  if (/sonnet/.test(model) && m === "B1" && n === 2) { process.stderr.write("boom"); process.exit(1); }',
  '  const h = /haiku/.test(model); const used = process.env.STUB_MODEL || model;',
  '  let rep = {};',
  '  if (m === "A1") rep = { wallKind: h && n === 3 ? "rate limit" : "captcha", nextStep: "restart tab" };',
  '  if (m === "B1") rep = { rows: [{ title: "Alpha", url: "https://a.test/", position: 1 }, { title: "Beta", url: h && n === 2 ? "https://x.test/" : "https://b.test/", position: 2 }] };',
  '  if (m === "C1") rep = { rows: [{ url: "https://c.test/", position: 3, holder: h && n === 1 ? "div" : "h1" }] };',
  '  if (m === "C2") rep = { rows: [{ url: h ? "https://www.d.test/page" : "https://e.test/", position: 1, holder: "ol" }] };',
  '  if (m === "B2") rep = { rows: h ? [] : [{ url: "https://z.test/", position: 1 }] };',
  '  const NM = { NA: "reddit.com", NB: "www.reddit.com", NC: "notreddit.com", ND: "reddit.example.com", NE: "reddit.com" };',
  '  if (NM[m]) rep = { rows: [{ domain: NM[m], position: 1, holder: "ol" }] };',
  '  console.log(JSON.stringify({ type: "result", is_error: false, result: JSON.stringify(rep), duration_ms: n === 3 ? 4000 : 1000, usage: { input_tokens: n === 3 ? 350 : 50, output_tokens: 50, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }, total_cost_usd: 0.01, modelUsage: { [used]: { inputTokens: 50, outputTokens: 50 } } }));',
  '});',
].join("\n");

async function scenarios(dir) {
  const results = [], check = checker(results);
  const tmp = mkTmp("meval");
  const script = path.join(dir, "model-eval.mjs");
  const put = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof s === "string" ? s : JSON.stringify(s)); };
  const cases = path.join(tmp, "cases"), out = path.join(tmp, "out"), stubDir = path.join(tmp, "stub"), empty = path.join(tmp, "empty");
  const mkCase = (name, answer, dir = cases) => { put(path.join(dir, name, "case.txt"), "CASE-" + name + " the captured page text " + (answer?.rows ?? []).map((w) => w.url || w.domain).join(" ")); put(path.join(dir, name, "question.txt"), "What is on this page?"); if (answer) put(path.join(dir, name, "answer.json"), "realGap" in answer || answer.__raw ? answer : { realGap: false, ...answer }); };
  const HK = "claude-haiku-5-5", SN = "claude-sonnet-5-5";
  mkCase("A1", { kind: "A", wallKind: "captcha", nextStep: "restart tab", realGap: true });
  mkCase("B1", { kind: "B", realGap: true, rows: [{ title: "Alpha", url: "https://a.test/", position: 1 }, { title: "Beta", url: "https://b.test/", position: 2 }] });
  mkCase("C1", { kind: "C", rows: [{ url: "https://c.test/", position: 3, holder: "h1" }] });
  mkCase("D1", null);
  put(path.join(stubDir, "stub.mjs"), STUB);
  fs.mkdirSync(empty, { recursive: true });
  const run = (args, cwd = empty, extra = {}) => { const r = spawnSync(process.execPath, [script, ...args], { encoding: "utf8", timeout: 120000, cwd, env: { ...process.env, MODEL_EVAL_CMD: path.join(stubDir, "stub.mjs"), STUB_DIR: stubDir, ...extra } }); return { code: r.status, out: (r.stdout || "") + (r.stderr || "") }; };
  const jread = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
  try {
    // ---- 1: usage with no argument and with --help, exit 0, nothing written
    const u0 = run([]), u1 = run(["--help"]);
    check("case 1: no argument and --help print the usage, exit 0, and write nothing", u0.code === 0 && u1.code === 0 && /usage/i.test(u0.out) && /usage/i.test(u1.out) && fs.readdirSync(empty).length === 0, JSON.stringify([u0, u1]).slice(0, 300));

    // ---- 2: run makes one call per case per model per run, the case on stdin, the model named, JSON output; a failed call is saved as failed
    const r = run(["run", cases, out, "--runs", "3"]);   // the default models: the pinned ids
    const calls = (fs.existsSync(path.join(stubDir, "calls.log")) ? fs.readFileSync(path.join(stubDir, "calls.log"), "utf8") : "").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
    const bad2 = [];
    if (r.code !== 0) bad2.push("exit " + r.code + " " + r.out.slice(0, 200));
    if (calls.length !== 24) bad2.push("calls " + calls.length);
    const c0 = calls[0];
    if (!c0 || !/CASE-A1/.test(c0.stdin) || !/What is on this page/.test(c0.stdin)) bad2.push("stdin of the first call");
    if (!c0 || !c0.args.includes("--output-format") || c0.args[c0.args.indexOf("--output-format") + 1] !== "json" || c0.args[c0.args.indexOf("--model") + 1] !== HK || !calls.some((c) => c.args[c.args.indexOf("--model") + 1] === SN) || !/JSON only/.test(c0.stdin)) bad2.push("args of the first call " + JSON.stringify(c0 && c0.args));
    const rawOk = jread(path.join(out, "raw", "A1", HK + "-1.json")), rawBad = jread(path.join(out, "raw", "B1", SN + "-2.json"));
    if (!rawOk || rawOk.ok !== true || !rawOk.cli || typeof rawOk.cli.result !== "string") bad2.push("raw A1 haiku-1 " + JSON.stringify(rawOk).slice(0, 200));
    if (!rawBad || rawBad.ok !== false) bad2.push("raw B1 sonnet-2 should be saved as failed: " + JSON.stringify(rawBad).slice(0, 200));
    check("case 2: run makes one call per case, model and run (24), the case on stdin, the model named, JSON output; a failed call is saved as failed", bad2.length === 0, bad2.join(" | "));

    // a reply that is missing on disk (run 3 of A1 by sonnet)
    fs.rmSync(path.join(out, "raw", "A1", SN + "-3.json"), { maxRetries: 0, force: true });
    const s = run(["score", cases, out]);
    const ev = jread(path.join(out, "eval.json")), md = fs.existsSync(path.join(out, "eval.md")) ? fs.readFileSync(path.join(out, "eval.md"), "utf8") : "";
    const cm = (c, m) => ev?.cases?.[c]?.models?.[m] ?? null;

    // ---- 3: A exact match; a failed or missing reply is wrong
    const bad3 = [];
    if (s.code !== 0) bad3.push("score exit " + s.code + " " + s.out.slice(0, 200));
    if (cm("A1", HK)?.right !== 2 || cm("A1", HK)?.runs !== 3) bad3.push("A1 haiku " + JSON.stringify(cm("A1", HK)?.right));
    if (cm("A1", SN)?.right !== 2 || cm("A1", SN)?.runs !== 3) bad3.push("A1 sonnet (one reply missing) " + JSON.stringify(cm("A1", SN)?.right));
    if (cm("B1", SN)?.right !== 2) bad3.push("B1 sonnet (one call failed) " + JSON.stringify(cm("B1", SN)?.right));
    check("case 3: kind A needs wallKind and nextStep exact; a missing reply and a failed call are wrong, never right", bad3.length === 0, bad3.join(" | "));

    // ---- 4: B counts a row only when url and position match; the share is printed
    const bad4 = [];
    if (cm("B1", HK)?.right !== 2) bad4.push("B1 haiku right " + cm("B1", HK)?.right);
    if (JSON.stringify(cm("B1", HK)?.shares) !== JSON.stringify([100, 50, 100])) bad4.push("B1 haiku shares " + JSON.stringify(cm("B1", HK)?.shares));
    check("case 4: kind B row counts only with url and position; right title and wrong url is not right; share per run is 100, 50, 100", bad4.length === 0, bad4.join(" | "));

    // ---- 5: C also needs the holder element
    const bad5 = [];
    if (cm("C1", HK)?.right !== 2) bad5.push("C1 haiku right " + cm("C1", HK)?.right);
    if (cm("C1", SN)?.right !== 3) bad5.push("C1 sonnet right " + cm("C1", SN)?.right);
    check("case 5: kind C row needs url, position and the holder element", bad5.length === 0, bad5.join(" | "));

    // ---- 6: min, p50, max of tokens and seconds (p50 is the median, never the mean) read from the result fields
    const bad6 = [];
    const t = cm("A1", HK)?.tokens, sec = cm("A1", HK)?.seconds;
    if (!t || t.min !== 100 || t.p50 !== 100 || t.max !== 400) bad6.push("tokens " + JSON.stringify(t));
    if (!sec || sec.min !== 1 || sec.p50 !== 1 || sec.max !== 4) bad6.push("seconds " + JSON.stringify(sec));
    if (ev?.kinds?.A?.models?.[HK]?.right !== 2) bad6.push("kind A haiku " + JSON.stringify(ev?.kinds?.A?.models?.[HK]?.right));
    if (!/100 \/ 100 \/ 400/.test(md) && !/100\/100\/400/.test(md)) bad6.push("eval.md has no tokens min/p50/max line");
    check("case 6: tokens and seconds are min/p50/max over the runs from the result fields; the p50 of 100, 100, 400 is 100", bad6.length === 0, bad6.join(" | "));

    // ---- 7: one verdict line per model, from the right rates
    const bad7 = [];
    const v = ev?.verdicts ?? [];
    if (!v.some((l) => /^claude-haiku-5-5: 4 of 6 runs right \(67%\)/.test(l))) bad7.push("haiku line " + JSON.stringify(v));
    if (!v.some((l) => /^claude-sonnet-5-5: 5 of 6 runs right \(83%\)/.test(l))) bad7.push("sonnet line " + JSON.stringify(v));
    if (!v.some((l) => /haiku trails sonnet by 16 points/.test(l))) bad7.push("compare line " + JSON.stringify(v));
    if (!/claude-haiku-5-5: 4 of 6 runs right/.test(md)) bad7.push("eval.md verdict");
    check("case 7: score writes one verdict line per model from the right rates of kinds A and C (B is a control), and one line that compares them", bad7.length === 0, bad7.join(" | "));

    // ---- 8: a case without answer.json is reported, never scored
    const bad8 = [];
    if (!Array.isArray(ev?.unscored) || !ev.unscored.includes("D1")) bad8.push("unscored " + JSON.stringify(ev?.unscored));
    if (ev?.cases?.D1) bad8.push("D1 was scored");
    if (!/D1/.test(md)) bad8.push("eval.md does not name D1");
    check("case 8: a case with no answer.json is named as unscored and never counted", bad8.length === 0, bad8.join(" | "));

    // ---- 10: a kind with no case is UNPROVEN and the report gives no model pick
    const bad10 = [];
    if (/no pick/.test(JSON.stringify(ev?.verdicts))) bad10.push("all three kinds scored but a no-pick line: " + JSON.stringify(ev?.verdicts));
    if (!ev?.kindStatus || ev.kindStatus.A !== "scored" || ev.kindStatus.B !== "scored" || ev.kindStatus.C !== "scored") bad10.push("kindStatus " + JSON.stringify(ev?.kindStatus));
    const cases2 = path.join(tmp, "cases2"), out2 = path.join(tmp, "out2");
    fs.cpSync(path.join(cases, "A1"), path.join(cases2, "A1"), { recursive: true }); fs.cpSync(path.join(cases, "B1"), path.join(cases2, "B1"), { recursive: true }); fs.cpSync(out, out2, { recursive: true });
    const s2 = run(["score", cases2, out2]);
    const ev2 = jread(path.join(out2, "eval.json")), md2 = fs.existsSync(path.join(out2, "eval.md")) ? fs.readFileSync(path.join(out2, "eval.md"), "utf8") : "";
    if (s2.code !== 0) bad10.push("score exit " + s2.code);
    if (ev2?.kindStatus?.C !== "UNPROVEN") bad10.push("kindStatus C " + JSON.stringify(ev2?.kindStatus));
    if (!/^C: UNPROVEN/m.test(md2) || !/C: UNPROVEN/.test(s2.out)) bad10.push("C: UNPROVEN line missing from eval.md or the output");
    if (!(ev2?.verdicts ?? []).some((l) => /^no pick: kind C not scored/.test(l))) bad10.push("no-pick line " + JSON.stringify(ev2?.verdicts));
    if (/trails|leads|level/.test(JSON.stringify(ev2?.verdicts))) bad10.push("a model pick was given: " + JSON.stringify(ev2?.verdicts));
    check("case 10: a kind with no case prints 'C: UNPROVEN', and the verdict says no pick until all three kinds are scored", bad10.length === 0, bad10.join(" | "));

    // ---- 11: a reply from another model than the one asked is wrong (the CLI's modelUsage names the model)
    const bad11 = [];
    const out3 = path.join(tmp, "out3"); fs.cpSync(out, out3, { recursive: true });
    const f11 = path.join(out3, "raw", "A1", HK + "-1.json"), raw11 = jread(f11);
    if (raw11?.cli) { raw11.cli.modelUsage = { "claude-opus-5-5": {} }; fs.writeFileSync(f11, JSON.stringify(raw11)); } else bad11.push("no raw reply at " + f11);
    const f11b = path.join(out3, "raw", "A1", HK + "-2.json"), raw11b = jread(f11b);
    if (raw11b?.cli) { delete raw11b.cli.modelUsage; fs.writeFileSync(f11b, JSON.stringify(raw11b)); } else bad11.push("no raw reply at " + f11b);
    run(["score", cases, out3]);
    const ev11 = jread(path.join(out3, "eval.json"));
    if (ev11?.cases?.A1?.models?.[HK]?.right !== 0) bad11.push("A1 haiku right " + JSON.stringify(ev11?.cases?.A1?.models?.[HK]?.right) + " (want 0: run 1 by another model, run 2 names none, run 3 wrong)");
    check("case 11: a reply the CLI reports from another model, or with no model named, scores wrong", bad11.length === 0, bad11.join(" | "));

    // ---- 12: check fails on an answer row whose domain is not in case.txt; score refuses that folder
    const bad12 = [];
    const cases4 = path.join(tmp, "cases4"), out4 = path.join(tmp, "out4");
    mkCase("C3", { kind: "C", rows: [{ domain: "f.test", url: null, position: 1, holder: "ol" }] }, cases4);
    const ok12 = run(["check", cases4]);
    if (ok12.code !== 0) bad12.push("check on a clean folder exit " + ok12.code + " " + ok12.out.slice(0, 200));
    if (run(["check", cases]).code !== 0) bad12.push("check on the main cases is not clean");
    put(path.join(cases4, "C3", "answer.json"), { kind: "C", rows: [{ domain: "f.test", url: null, position: 1, holder: "ol" }, { domain: "g.test", url: null, position: 2, holder: "ol" }] });
    const no12 = run(["check", cases4]), sc12 = run(["score", cases4, out4]);
    if (no12.code !== 1 || !/case C3 row 2: g\.test is not in case\.txt/.test(no12.out)) bad12.push("check on an invented row: exit " + no12.code + " " + no12.out.slice(0, 200));
    if (sc12.code === 0 || fs.existsSync(path.join(out4, "eval.json"))) bad12.push("score ran on a folder that fails check: exit " + sc12.code);
    check("case 12: check fails (exit 1, case and row named) on an answer row whose domain is not in case.txt, and score refuses that folder", bad12.length === 0, bad12.join(" | "));

    // ---- 13: a url-less answer row scores on domain + position; an empty B answer is right only with no row invented
    const bad13 = [];
    const cases5 = path.join(tmp, "cases5"), out5 = path.join(tmp, "out5");
    mkCase("C2", { kind: "C", rows: [{ domain: "d.test", url: null, position: 1, holder: "ol" }] }, cases5);
    mkCase("B2", { kind: "B", rows: [] }, cases5);
    run(["run", cases5, out5, "--runs", "1"]); run(["score", cases5, out5]);
    const ev13 = jread(path.join(out5, "eval.json"));
    if (ev13?.cases?.C2?.models?.[HK]?.right !== 1) bad13.push("C2 haiku (www.d.test/page, position 1) right " + JSON.stringify(ev13?.cases?.C2?.models?.[HK]?.right));
    if (ev13?.cases?.C2?.models?.[SN]?.right !== 0) bad13.push("C2 sonnet (e.test) right " + JSON.stringify(ev13?.cases?.C2?.models?.[SN]?.right));
    if (ev13?.cases?.B2?.models?.[HK]?.right !== 1) bad13.push("B2 haiku (no rows) right " + JSON.stringify(ev13?.cases?.B2?.models?.[HK]?.right));
    if (ev13?.cases?.B2?.models?.[SN]?.right !== 0) bad13.push("B2 sonnet (an invented row) right " + JSON.stringify(ev13?.cases?.B2?.models?.[SN]?.right));
    check("case 13: a url-less answer row scores on domain + position; an empty answer is right only when the reply invents no row", bad13.length === 0, bad13.join(" | "));

    // ---- 14: no pick while kind A or B is not a real gap from the BEFORE run
    const bad14 = [];
    const cases6 = path.join(tmp, "cases6"), out6 = path.join(tmp, "out6");
    fs.cpSync(cases, cases6, { recursive: true }); fs.cpSync(out, out6, { recursive: true });
    const a14 = jread(path.join(cases6, "B1", "answer.json")) ?? {}; a14.realGap = false; put(path.join(cases6, "B1", "answer.json"), a14);
    run(["score", cases6, out6]);
    const v14 = jread(path.join(out6, "eval.json"))?.verdicts ?? [];
    if (!v14.some((l) => /^no pick: kind B not a real gap from the BEFORE run/.test(l))) bad14.push("no-pick line " + JSON.stringify(v14));
    if (/trails|leads|level/.test(JSON.stringify(v14))) bad14.push("a model pick was given: " + JSON.stringify(v14));
    check("case 14: the report gives no pick until an A case and a B case are real gaps from the BEFORE run", bad14.length === 0, bad14.join(" | "));

    // ---- 15: a site-name row matches the domain's name part only, never a substring
    const bad15 = [];
    const cases7 = path.join(tmp, "cases7"), out7 = path.join(tmp, "out7");
    for (const n of ["NA", "NB", "NC", "ND"]) mkCase(n, { kind: "C", rows: [{ domain: "reddit", url: null, position: 1, holder: "ol" }] }, cases7);
    mkCase("NE", { kind: "C", rows: [{ domain: "reddit.com", url: null, position: 1, holder: "ol" }] }, cases7);
    run(["run", cases7, out7, "--runs", "1"]); run(["score", cases7, out7]);
    const ev15 = jread(path.join(out7, "eval.json"));
    const want15 = { NA: 1, NB: 1, NC: 0, ND: 0, NE: 1 };
    for (const n of Object.keys(want15)) if (ev15?.cases?.[n]?.models?.[HK]?.right !== want15[n]) bad15.push(n + " right " + JSON.stringify(ev15?.cases?.[n]?.models?.[HK]?.right) + " want " + want15[n]);
    check("case 15: a site-name row matches reddit.com and www.reddit.com, not notreddit.com or reddit.example.com; a full-domain row still matches", bad15.length === 0, bad15.join(" | "));

    // ---- 16: the tool refuses an answer file with an unknown or a missing field, naming the file and the field
    const bad16 = [];
    const cases8 = path.join(tmp, "cases8"), out8 = path.join(tmp, "out8");
    mkCase("G1", { kind: "B", realGap: false, gap: true, rows: [] }, cases8);
    mkCase("G2", { realGap: false, rows: [] }, cases8);
    mkCase("G3", { kind: "A", realGap: false, wallKind: "captcha" }, cases8);
    mkCase("G4", { kind: "B", realGap: "yes", rows: [] }, cases8);
    mkCase("G5", null, cases8); put(path.join(cases8, "G5", "case.txt"), "x"); put(path.join(cases8, "G5", "answer.json"), { kind: "B", rows: [] });
    mkCase("G6", { kind: "B", realGap: false, gapNote: "a note", rows: [] }, cases8);
    const c16 = run(["check", cases8]), s16 = run(["score", cases8, out8]);
    if (c16.code !== 1 || !/G1[\\/]answer\.json.*field gap/.test(c16.out)) bad16.push("unknown field gap: exit " + c16.code + " " + c16.out.slice(0, 200));
    if (!/G2[\\/]answer\.json.*field kind/.test(c16.out)) bad16.push("missing kind not named: " + c16.out.slice(0, 200));
    if (!/G3[\\/]answer\.json.*field nextStep/.test(c16.out)) bad16.push("missing nextStep not named: " + c16.out.slice(0, 200));
    if (!/G4[\\/]answer\.json.*field realGap/.test(c16.out)) bad16.push("non-boolean realGap not named: " + c16.out.slice(0, 300));
    if (!/G5[\\/]answer\.json.*field realGap/.test(c16.out)) bad16.push("missing realGap not named: " + c16.out.slice(0, 300));
    if (/G6/.test(c16.out)) bad16.push("gapNote refused: " + c16.out.slice(0, 300));
    if (s16.code === 0 || fs.existsSync(path.join(out8, "eval.json"))) bad16.push("score ran on a folder with a bad field: exit " + s16.code);
    check("case 16: check and score refuse an answer file with an unknown or missing field, naming file and field", bad16.length === 0, bad16.join(" | "));

    // ---- 17: with every realGap false the report says plainly that it scored controls only and gives no pick until real gaps exist
    const bad17 = [];
    const cases9 = path.join(tmp, "cases9"), out9 = path.join(tmp, "out9");
    fs.cpSync(cases, cases9, { recursive: true }); fs.cpSync(out, out9, { recursive: true });
    for (const n of fs.readdirSync(cases9)) { const f = path.join(cases9, n, "answer.json"); const a = jread(f); if (a) { a.realGap = false; put(f, a); } }
    const s17 = run(["score", cases9, out9]);
    const v17 = jread(path.join(out9, "eval.json"))?.verdicts ?? [];
    const line17 = (v) => v.some((l) => /scored controls only/.test(l) && /no pick until the AFTER run's walls give real gaps/.test(l));
    if (!line17(v17)) bad17.push("controls-only line missing: " + JSON.stringify(v17));
    if (!/scored controls only/.test(s17.out) || !/scored controls only/.test(fs.readFileSync(path.join(out9, "eval.md"), "utf8"))) bad17.push("controls-only line not in the stdout and eval.md");
    const a17 = jread(path.join(cases9, "A1", "answer.json")); a17.realGap = true; put(path.join(cases9, "A1", "answer.json"), a17);
    run(["score", cases9, out9]);
    const w17 = jread(path.join(out9, "eval.json"))?.verdicts ?? [];
    if (line17(w17)) bad17.push("controls-only line printed while one case is a real gap: " + JSON.stringify(w17));
    check("case 17: with every realGap false the report says it scored controls only and gives no pick until the AFTER run's walls give real gaps", bad17.length === 0, bad17.join(" | "));

    // ---- 9: no em dash, no en dash
    const dashes = [String.fromCharCode(8212), String.fromCharCode(8211)];
    const bad9 = ["model-eval.mjs", "test-model-eval.mjs"].filter((f) => { let x = ""; try { x = fs.readFileSync(path.join(dir, f), "utf8"); } catch { return true; } return dashes.some((d) => x.includes(d)); });
    check("case 9: the tool and this test hold no em dash and no en dash", bad9.length === 0, bad9.join());
  } finally { rmTmp(tmp); }
  return results;
}

const ME = "model-eval.mjs";
const MUTANTS = [
  { name: "a row with the right title but a wrong url counts right", patches: [{ file: ME, from: "const urlOk = want.url ? String(got.url) === String(want.url) : !!want.domain && sameSite(got.url || got.domain, want.domain);", to: "const urlOk = true;" }], expect: [/^case 4:/] },
  { name: "the mean is printed as the p50", patches: [{ file: ME, from: "const mid = (s) => s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;", to: "const mid = (s) => s.reduce((x, y) => x + y, 0) / s.length;" }], expect: [/^case 6:/] },
  { name: "a site name matches by substring", patches: [{ file: ME, from: ": nameOf(gotDomain) === domainOf(wantDomain));", to: ": domainOf(gotDomain).includes(domainOf(wantDomain)));" }], expect: [/^case 15:/] },
  { name: "a missing or non-boolean realGap is accepted", patches: [{ file: ME, from: "if (typeof ans.realGap !== \"boolean\") bad.push(", to: "if (false) bad.push(" }], expect: [/^case 16:/] },
  { name: "a missing reply counts right", patches: [{ file: ME, from: "if (!raw) return { right: false, share: 0 };", to: "if (!raw) return { right: true, share: 100 };" }], expect: [/^case 3:/] },
  { name: "a reply from another model counts", patches: [{ file: ME, from: "  if (!used.length || used.some((m) => !m.startsWith(String(raw.model)))) return { right: false, share: 0 };", to: "  if (false) return { right: false, share: 0 };" }], expect: [/^case 11:/] },
  { name: "check passes a row its case.txt does not hold", patches: [{ file: ME, from: "      else if (!text.includes(needle)) bad.push(", to: "      else if (false) bad.push(" }], expect: [/^case 12:/] },
  { name: "a url-less row matches on position alone", patches: [{ file: ME, from: "!!want.domain && sameSite(got.url || got.domain, want.domain);", to: "!!want.domain;" }], expect: [/^case 13:/] },
  { name: "an empty answer is always wrong", patches: [{ file: ME, from: "if (!want.length) { const ok = rows.length === 0;", to: "if (!want.length) { const ok = false;" }], expect: [/^case 13:/] },
  { name: "a kind with no case still gives a pick", patches: [{ file: ME, from: "  if (missing.length) verdicts.push(", to: "  if (false) verdicts.push(" }, { file: ME, from: "if (!missing.length && !noGap.length && H && N) {", to: "if (!noGap.length && H && N) {" }], expect: [/^case 10:/] },
  { name: "the controls-only line is never printed", patches: [{ file: ME, from: "  if (!anyGap) verdicts.push(", to: "  if (false) verdicts.push(" }], expect: [/^case 17:/] },
  { name: "no real-gap gate on the pick", patches: [{ file: ME, from: 'const noGap = ["A", "B"].filter((k) => kindStatus[k] === "scored" && !realGap[k]);', to: "const noGap = [];" }], expect: [/^case 14:/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-model-eval.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "MODEL EVAL", scenarios, MUTANTS, scriptsDir, argv: A }));
}
