// Usage: node model-eval.mjs run CASESDIR OUTDIR [--models claude-haiku-5-5,claude-sonnet-5-5] [--runs 3] [--timeout-sec 240]
//        node model-eval.mjs score CASESDIR OUTDIR
//        node model-eval.mjs check CASESDIR
// Runs frozen eval cases through headless Claude (the Claude login, one call at a time) and scores the replies by program.
// A case is a folder: case.txt (the captured text), question.txt, answer.json (written before scoring; kind A, B or C).
//   A: { kind, wallKind, nextStep }          exact match of both
//   B: { kind, rows: [{ url, position }] }   a row counts when url and position both match
//   C: { kind, rows: [{ url, position, holder }] }   as B, and the holder element matches too
// A case is right at 100% of its rows; the share is printed. Tokens and seconds are read from the CLI's own result fields, never estimated.
// run saves OUTDIR/raw/CASE/MODEL-N.json (a failed or timed-out call is saved as failed); score writes OUTDIR/eval.json and OUTDIR/eval.md.
// check CASESDIR fails (exit 1, naming case and row) when an answer row's domain or url is not in its case.txt; score refuses such a folder.
// Each call names a pinned model id; score counts a reply wrong unless every model the CLI reports (modelUsage) is the one asked for.
// A url-less answer row scores on domain + position. B cases are controls: reported apart, never in the model pick.
// No pick until kinds A, B and C are scored and an A case and a B case carry "realGap": true (a gap proven by the BEFORE run).
// Test seam: env MODEL_EVAL_CMD names a node script that stands in for the claude command.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { isMain } from "./lib-main.mjs";

const MODELS = "claude-haiku-5-5,claude-sonnet-5-5";
const USAGE = "usage: node model-eval.mjs run CASESDIR OUTDIR [--models " + MODELS + "] [--runs 3] [--timeout-sec 240]\n       node model-eval.mjs score CASESDIR OUTDIR\n       node model-eval.mjs check CASESDIR";
const jread = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^﻿/, "")); } catch { return null; } };
const flag = (a, name, dflt) => (a.includes(name) ? a[a.indexOf(name) + 1] : dflt);
const caseNames = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => fs.statSync(path.join(dir, n)).isDirectory()).sort() : []);

// ---- run
const REPLY_SHAPE = {
  A: 'Reply with JSON only: {"wallKind": "...", "nextStep": "..."}',
  B: 'Reply with JSON only: {"rows": [{"position": 1, "title": "...", "url": "...", "domain": "..."}]}; "rows": [] when no result is in the text',
  C: 'Reply with JSON only: {"rows": [{"position": 1, "title": "...", "url": "...", "domain": "...", "holder": "..."}]}; "rows": [] when no result is in the text',
};
function callOnce(model, input, timeoutSec) {
  const args = ["-p", "--model", model, "--output-format", "json", "--no-session-persistence", "--tools", ""];
  const cmd = process.env.MODEL_EVAL_CMD;
  const argv = cmd ? [process.execPath, cmd, ...args] : ["claude", ...args];
  const env = { ...process.env, CLAUDE_SYNC_SKIP: "1", CLAUDE_LEARN_SKIP: "1" };
  delete env.ANTHROPIC_API_KEY;
  const r = spawnSync(argv[0], argv.slice(1), { input, encoding: "utf8", timeout: timeoutSec * 1000, windowsHide: true, env, maxBuffer: 64 * 1024 * 1024 });
  const timedOut = !!(r.error && r.error.code === "ETIMEDOUT");
  let cli = null; try { cli = JSON.parse(r.stdout || ""); } catch { cli = null; }
  const ok = !r.error && r.status === 0 && !!cli && !cli.is_error && typeof cli.result === "string";
  return { ok, timedOut, exitCode: r.status, error: r.error ? String(r.error.message).slice(0, 200) : ok ? null : String(r.stderr || "no usable result").trim().slice(0, 200), cli };
}
function runAll(casesDir, outDir, a) {
  const models = flag(a, "--models", MODELS).split(",").map((s) => s.trim()).filter(Boolean);
  const runs = Number(flag(a, "--runs", "3")), timeoutSec = Number(flag(a, "--timeout-sec", "240"));
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "run.json"), JSON.stringify({ models, runs }, null, 1) + "\n");
  let n = 0;
  for (const name of caseNames(casesDir)) {
    const cf = path.join(casesDir, name, "case.txt"), qf = path.join(casesDir, name, "question.txt");
    if (!fs.existsSync(cf) || !fs.existsSync(qf)) continue;
    const kind = (jread(path.join(casesDir, name, "answer.json")) ?? {}).kind;   // the kind only, to name the reply shape; never the answer
    const input = fs.readFileSync(qf, "utf8").trimEnd() + "\n" + (REPLY_SHAPE[kind] ?? REPLY_SHAPE.B) + "\n\n" + fs.readFileSync(cf, "utf8");
    for (const model of models) for (let i = 1; i <= runs; i++) {
      const r = callOnce(model, input, timeoutSec);
      const f = path.join(outDir, "raw", name, model + "-" + i + ".json");
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, JSON.stringify({ case: name, model, run: i, ...r }, null, 1) + "\n");
      n++;
    }
  }
  console.log("MODEL-EVAL RUN: " + n + " calls saved under " + path.join(outDir, "raw"));
  return 0;
}

// ---- score
const replyOf = (text) => {
  const t = String(text ?? ""), tries = [t.trim(), t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1), t.slice(t.indexOf("["), t.lastIndexOf("]") + 1)];
  for (const s of tries) { if (!s) continue; try { const j = JSON.parse(s); if (j && typeof j === "object") return j; } catch { /* next */ } }
  return null;
};
const domainOf = (s) => String(s ?? "").trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0];
const nameOf = (d) => {   // the domain's name part: the label before the public suffix (www dropped); a dotless text is its own name
  const p = domainOf(d).split(".");
  if (p.length < 2) return p[0];
  p.pop();
  if (p.length > 1 && ["co", "com", "org", "net", "gov", "edu", "ac"].includes(p[p.length - 1])) p.pop();
  return p[p.length - 1];
};
const sameSite = (gotDomain, wantDomain) => (domainOf(wantDomain).includes(".") ? domainOf(gotDomain) === domainOf(wantDomain) : nameOf(gotDomain) === domainOf(wantDomain));   // a site name matches the name part only, never a substring
function rowMatch(got, want, kind) {
  const urlOk = want.url ? String(got.url) === String(want.url) : !!want.domain && sameSite(got.url || got.domain, want.domain);   // a url-less answer row scores on domain + position
  const posOk = String(got.position) === String(want.position);
  const holderOk = kind !== "C" || String(got.holder) === String(want.holder);
  return urlOk && posOk && holderOk;
}
function scoreRun(raw, ans) {
  if (!raw) return { right: false, share: 0 };
  if (!raw.ok || !raw.cli) return { right: false, share: 0 };
  const used = raw.cli.modelUsage && typeof raw.cli.modelUsage === "object" ? Object.keys(raw.cli.modelUsage) : [];
  if (!used.length || used.some((m) => !m.startsWith(String(raw.model)))) return { right: false, share: 0 };   // a reply from any other model than the one asked is wrong
  const rep = replyOf(raw.cli.result);
  if (!rep) return { right: false, share: 0 };
  if (ans.kind === "A") { const ok = rep.wallKind === ans.wallKind && rep.nextStep === ans.nextStep; return { right: ok, share: ok ? 100 : 0 }; }
  const rows = Array.isArray(rep) ? rep : Array.isArray(rep.rows) ? rep.rows : [];
  const want = Array.isArray(ans.rows) ? ans.rows : [];
  if (!want.length) { const ok = rows.length === 0; return { right: ok, share: ok ? 100 : 0 }; }   // an empty answer: right only when no row is invented
  const hit = want.filter((w) => rows.some((g) => g && typeof g === "object" && rowMatch(g, w, ans.kind))).length;
  return { right: hit === want.length, share: Math.round((hit * 100) / want.length) };
}
const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
const tokensOf = (cli) => { const u = cli && cli.usage; return u && typeof u === "object" ? num(u.input_tokens) + num(u.output_tokens) + num(u.cache_creation_input_tokens) + num(u.cache_read_input_tokens) : null; };
const secondsOf = (cli) => (cli && typeof cli.duration_ms === "number" ? cli.duration_ms / 1000 : null);
function spread(xs) {
  const s = xs.filter((x) => typeof x === "number").sort((x, y) => x - y);
  if (!s.length) return null;
  const mid = (s) => s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  return { min: s[0], p50: mid(s), max: s[s.length - 1] };
}
const pct = (right, runs) => (runs ? Math.round((right * 100) / runs) : 0);
function sum(list) {   // list of per-run records -> { right, runs, shares, tokens, seconds }
  return { right: list.filter((x) => x.right).length, runs: list.length, shares: list.map((x) => x.share), tokens: spread(list.map((x) => x.tokens)), seconds: spread(list.map((x) => x.seconds)) };
}
const fmt = (s) => (s ? s.min + " / " + s.p50 + " / " + s.max : "none");
function scoreAll(casesDir, outDir) {
  const bad = checkCases(casesDir);
  if (bad.length) { console.log(bad.join("\n") + "\nMODEL-EVAL SCORE REFUSED: the answer key names what its case.txt does not hold; fix it and run check"); return 1; }
  const meta = jread(path.join(outDir, "run.json")) ?? { models: MODELS.split(","), runs: 3 };
  const cases = {}, kinds = {}, unscored = [], per = {}, realGap = { A: false, B: false };
  let anyGap = false;   // true once any answer file carries realGap true
  for (const name of caseNames(casesDir)) {
    const ans = jread(path.join(casesDir, name, "answer.json"));
    if (!ans || !["A", "B", "C"].includes(ans.kind)) { unscored.push(name); continue; }
    cases[name] = { kind: ans.kind, models: {} };
    if (ans.realGap === true && ans.kind in realGap) realGap[ans.kind] = true;
    if (ans.realGap === true) anyGap = true;
    for (const model of meta.models) {
      const list = [];
      for (let i = 1; i <= meta.runs; i++) {
        const raw = jread(path.join(outDir, "raw", name, model + "-" + i + ".json"));
        const sc = scoreRun(raw, ans);
        list.push({ ...sc, tokens: raw && raw.ok ? tokensOf(raw.cli) : null, seconds: raw && raw.ok ? secondsOf(raw.cli) : null });
      }
      cases[name].models[model] = sum(list);
      ((kinds[ans.kind] ??= { models: {} }).models[model] ??= []).push(...list);
      if (ans.kind !== "B") (per[model] ??= []).push(...list);   // B cases are controls: never in the pick
    }
  }
  for (const k of Object.keys(kinds)) for (const m of Object.keys(kinds[k].models)) kinds[k].models[m] = sum(kinds[k].models[m]);
  const overall = {}; for (const m of meta.models) overall[m] = sum(per[m] ?? []);
  const verdicts = meta.models.map((m) => m + ": " + overall[m].right + " of " + overall[m].runs + " runs right (" + pct(overall[m].right, overall[m].runs) + "%), tokens p50 " + (overall[m].tokens ? overall[m].tokens.p50 : "none") + ", seconds p50 " + (overall[m].seconds ? overall[m].seconds.p50 : "none"));
  const kindStatus = {}; for (const k of ["A", "B", "C"]) kindStatus[k] = kinds[k] ? "scored" : "UNPROVEN";
  const missing = Object.keys(kindStatus).filter((k) => kindStatus[k] !== "scored");
  const noGap = ["A", "B"].filter((k) => kindStatus[k] === "scored" && !realGap[k]);
  const H = meta.models.find((m) => /haiku/.test(m)), N = meta.models.find((m) => /sonnet/.test(m));
  if (missing.length) verdicts.push("no pick: kind " + missing.join(", ") + " not scored");   // no model pick until all three kinds are scored
  if (noGap.length) verdicts.push("no pick: kind " + noGap.join(", ") + " not a real gap from the BEFORE run");   // and A and B are real gaps
  if (!anyGap) verdicts.push("no pick: every answer file has realGap false, so this eval scored controls only; no pick until the AFTER run's walls give real gaps");
  if (!missing.length && !noGap.length && H && N) {
    const d = pct(overall[N].right, overall[N].runs) - pct(overall[H].right, overall[H].runs);
    verdicts.push(d > 0 ? "haiku trails sonnet by " + d + " points on right answers" : d < 0 ? "haiku leads sonnet by " + -d + " points on right answers" : "haiku and sonnet are level on right answers");
  }
  const ev = { models: meta.models, runs: meta.runs, kindStatus, unscored, cases, kinds, overall, verdicts };
  fs.writeFileSync(path.join(outDir, "eval.json"), JSON.stringify(ev, null, 1) + "\n");
  const L = ["# Model eval", "", ...verdicts.map((v) => "- " + v), "", ...Object.keys(kindStatus).filter((k) => kindStatus[k] !== "scored").map((k) => k + ": UNPROVEN (no case)"), ""];
  const table = (title, byModel) => { L.push("## " + title); for (const m of meta.models) { const x = byModel[m]; if (x) L.push("- " + m + ": right " + x.right + " of " + x.runs + "; shares " + x.shares.join(", ") + "; tokens min/p50/max " + fmt(x.tokens) + "; seconds min/p50/max " + fmt(x.seconds)); } L.push(""); };
  for (const k of Object.keys(kinds).sort()) table("Kind " + k + (k === "B" ? " (controls, not in the pick)" : ""), kinds[k].models);
  for (const n of Object.keys(cases)) table("Case " + n + " (kind " + cases[n].kind + ")", cases[n].models);
  if (unscored.length) L.push("## Unscored (no usable answer.json)", ...unscored.map((n) => "- " + n), "");
  fs.writeFileSync(path.join(outDir, "eval.md"), L.join("\n"));
  console.log("MODEL-EVAL SCORE: " + verdicts.join(" | ") + missing.map((k) => " | " + k + ": UNPROVEN").join(""));
  return 0;
}

// ---- check: every answer row names a domain (or url) its case.txt holds; a row it does not hold is invented
const ANSWER_FIELDS = ["kind", "rows", "wallKind", "nextStep", "realGap", "query", "note", "element", "urlNote", "gapNote", "saved_parse_rows", "domainsNotFoundInRawText"];   // the one field set of an answer file
function fieldErrors(name, ans) {
  const f = "case " + name + "/answer.json";
  const bad = Object.keys(ans).filter((k) => !ANSWER_FIELDS.includes(k)).map((k) => "CHECK FAIL: " + f + ": unknown field " + k);
  if (typeof ans.realGap !== "boolean") bad.push("CHECK FAIL: " + f + ": " + ("realGap" in ans ? "field realGap must be true or false" : "missing field realGap"));
  if (!["A", "B", "C"].includes(ans.kind)) bad.push("CHECK FAIL: " + f + ": missing or unknown field kind");
  else if (ans.kind === "A") for (const k of ["wallKind", "nextStep"]) { if (typeof ans[k] !== "string") bad.push("CHECK FAIL: " + f + ": missing field " + k); }
  else if (!Array.isArray(ans.rows)) bad.push("CHECK FAIL: " + f + ": missing field rows");
  return bad;
}
function checkCases(casesDir) {
  const bad = [];
  for (const name of caseNames(casesDir)) {
    const ans = jread(path.join(casesDir, name, "answer.json"));
    if (ans && typeof ans === "object") bad.push(...fieldErrors(name, ans));
    if (!ans || !Array.isArray(ans.rows)) continue;
    let text = ""; try { text = fs.readFileSync(path.join(casesDir, name, "case.txt"), "utf8").toLowerCase(); } catch { /* no case.txt: every row fails */ }
    ans.rows.forEach((row, i) => {
      const needle = row && (row.domain ? domainOf(row.domain) : row.url ? domainOf(row.url) : "");
      if (!needle) bad.push("CHECK FAIL: case " + name + " row " + (i + 1) + ": no domain or url");
      else if (!text.includes(needle)) bad.push("CHECK FAIL: case " + name + " row " + (i + 1) + ": " + needle + " is not in case.txt");
    });
  }
  return bad;
}

function main(a) {
  const [cmd, casesDir, outDir] = a;
  if (!["run", "score", "check"].includes(cmd) || !casesDir || (cmd !== "check" && !outDir)) { console.log(USAGE); return cmd ? 2 : 0; }
  if (!fs.existsSync(casesDir)) { console.log("CASESDIR not found: " + casesDir); return 2; }
  if (cmd === "check") { const bad = checkCases(casesDir); console.log(bad.length ? bad.join("\n") : "MODEL-EVAL CHECK: every answer row is in its case.txt (" + caseNames(casesDir).length + " cases)"); return bad.length ? 1 : 0; }
  return cmd === "run" ? runAll(casesDir, outDir, a.slice(3)) : scoreAll(casesDir, outDir);
}
if (isMain(import.meta.url)) {
  const a = process.argv.slice(2);
  if (a.includes("--help")) { console.log(USAGE); process.exit(0); }
  process.exit(main(a));
}
