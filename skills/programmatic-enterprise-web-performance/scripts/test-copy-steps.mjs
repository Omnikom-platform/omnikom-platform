// Usage: node test-copy-steps.mjs [--scripts <dir>] [--quiet] [--mutants] [--only <id>]
// Test of the two manifest steps client-copy (scripts/analysis-copy.mjs since AB-8: the report printed from the judge's analysis) and client-copy-pdf (scripts/client-copy-pdf.mjs) in pipeline.json, read the way the
// engine reads them, through a fake file system with INVENTED paths and times (no real file is touched, no network, no browser: neither script is run).
// What is pinned: each step's script, args, inputs, outputs, evidence, dependencies and flags; that the copy lists the four files analysis-copy.mjs reads
// (the three analysis files and the profile) and depends on the judge that writes them; that an analysis file or the profile written after the copy makes the
// step run again (input-newer) and the engine's log does not; that the copy's evidence is its own html and numbers sheet; that a missing analysis file is a
// missing input the engine can name; that the PDF follows the html (a newer html makes it not done).
// --mutants: watched-fail. Copies the skill, breaks one thing at a time, runs this test against the copy and requires the named
//   case to go red (green = the case measures nothing, or the patch never applied; a `from` that occurs other than once is refused).
// Exit 0 = all pass, exit 1 = a case failed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const args = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(args.includes("--scripts") ? args[args.indexOf("--scripts") + 1] : here);
const quiet = args.includes("--quiet");
const skill = path.dirname(dir);

// ---------------------------------------------------------------- mutants
if (args.includes("--mutants") || args.includes("--targets-only")) {
  const MUT = [
    // the judge's rows follow the new order (HEAD 2026-12-23 4:02 AM: the copy waits for the judge to end and does not need its answer)
    { id: "writer-file-not-an-input", file: "../pipeline.json", from: '"{pewp}/writer.json",\n    "{pewp}/writer.sheet.json",\n    "{pewp}/writer.answer.json",\n    "{pewp}/profile.json"', to: '"{pewp}/writer.sheet.json",\n    "{pewp}/writer.answer.json",\n    "{pewp}/profile.json"', red: "case 3:" },
    { id: "judge-a-dependency-again", file: "../pipeline.json", from: '"dependsOn": [\n    "audit-writer",\n    "verify"\n   ],', to: '"dependsOn": [\n    "analysis-judge",\n    "audit-writer",\n    "verify"\n   ],', red: "case 1:" },
    { id: "judge-not-waited-for", file: "../pipeline.json", from: '"after": [\n    "analysis-judge"\n   ],\n   "dependsOn": [\n    "audit-writer",', to: '"dependsOn": [\n    "audit-writer",', red: "case 1:" },
    { id: "engine-log-an-input", file: "../pipeline.json", from: '"inputs": [\n    "{pewp}/writer.json",', to: '"inputs": [\n    "{pewp}/seo-run.json",\n    "{pewp}/writer.json",', red: "case 4:" },
    { id: "copy-outputs-empty", file: "../pipeline.json", from: '"outputs": [\n    "{pewp}/client-copy/*.html",\n    "{pewp}/client-copy/numbers-*.tsv",\n    "{pewp}/domain-facts/lead.json"\n   ],', to: '"outputs": [],', red: "case 1:" },
    { id: "lead-not-an-output", file: "../pipeline.json", from: '"{pewp}/client-copy/numbers-*.tsv",\n    "{pewp}/domain-facts/lead.json"\n   ],\n   "after"', to: '"{pewp}/client-copy/numbers-*.tsv"\n   ],\n   "after"', red: "case 1:" },
    { id: "pdf-not-heavy", file: "../pipeline.json", from: '"heavy": true,\n   "hits": "none",\n   "pace": null,\n   "timeoutMinutes": 20,', to: '"heavy": false,\n   "hits": "none",\n   "pace": null,\n   "timeoutMinutes": 20,', red: "case 1:" },
    { id: "pdf-no-dependency", file: "../pipeline.json", from: '"dependsOn": [\n    "client-copy"\n   ],', to: '"dependsOn": [],', red: "case 7:" },
    { id: "pdf-no-input", file: "../pipeline.json", from: '"inputs": [\n    "{pewp}/client-copy/*.html"\n   ],', to: '"inputs": [],', red: "case 7:" },
    { id: "the-old-script", file: "../pipeline.json", from: '"script": "scripts/analysis-copy.mjs"', to: '"script": "scripts/client-copy.mjs"', red: "case 1:" },
    { id: "out-folder-moved", file: "../pipeline.json", from: '"--out",\n    "{pewp}/client-copy"', to: '"--out",\n    "{pewp}/copy"', red: "case 1:" },
    { id: "profile-not-an-input", file: "../pipeline.json", from: '"{pewp}/writer.answer.json",\n    "{pewp}/profile.json"\n   ],\n   "outputs": [\n    "{pewp}/client-copy/*.html"', to: '"{pewp}/writer.answer.json"\n   ],\n   "outputs": [\n    "{pewp}/client-copy/*.html"', red: "case 4:" },
    { id: "numbers-sheet-not-evidence", file: "../pipeline.json", from: '"evidence": [\n    "{pewp}/client-copy/*.html",\n    "{pewp}/client-copy/numbers-*.tsv"\n   ],', to: '"evidence": [\n    "{pewp}/client-copy/*.html"\n   ],', red: "case 5:" },
  ];
  // --targets-only (mutant-targets.mjs, the landing-time check, 2026-12-10): count each "from" in its file, as runOne does; starts nothing
  if (args.includes("--targets-only")) {
    let missing = 0;
    for (const m of MUT) {
      let src = ""; try { src = fs.readFileSync(path.join(dir, m.file), "utf8"); } catch { /* counted as 0 times */ }
      const hits = src.split(m.from).length - 1;
      if (hits !== 1) { missing++; console.log(`MUTANT TARGET MISSING: ${m.id} (test-copy-steps.mjs): ${m.file} found ${hits} times`); }
    }
    console.log(`TARGETS-ONLY test-copy-steps.mjs: ${MUT.length} mutants, ${missing} missing`);
    process.exit(missing ? 1 : 0);
  }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "copysteps-mut-"));
  let ok = 0;
  const runOne = (m) => new Promise((resolve) => {
    const copy = path.join(root, m.id);
    fs.cpSync(skill, copy, { recursive: true, filter: (s) => !/[\\/](runs|site-checks|\.git)([\\/]|$)/.test(s) });
    const f = path.join(copy, "scripts", m.file); const src = fs.readFileSync(f, "utf8");
    const hits = src.split(m.from).length - 1;
    if (hits !== 1) return resolve({ good: false, line: `MUTANT ${m.id}: PATCH DID NOT APPLY (target text found ${hits} times in ${m.file})` });
    fs.writeFileSync(f, src.replace(m.from, () => m.to));
    const c = spawn(process.execPath, ["--max-old-space-size=256", path.join(copy, "scripts", "test-copy-steps.mjs"), "--scripts", path.join(copy, "scripts"), "--quiet"], { stdio: ["ignore", "pipe", "pipe"] });
    let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d));
    const t = setTimeout(() => c.kill(), 300000);
    c.on("close", (code) => {
      clearTimeout(t);
      const failed = (out.match(/^FAIL .*$/gm) || []).map((l) => l.slice(5).split(" :: ")[0]);
      const hit = failed.some((n) => n.startsWith(m.red));
      // a crash is never a catch (UNIFY m-sweep2, as test-run-home): a missing module (since d2548e63 lib-position.mjs imports ../schemas/engine-parts.json) or a kill at the time limit counts as survived
      const crash = code === null ? "killed (no exit code)" : ((out.match(/ERR_MODULE_NOT_FOUND[^\n]*|Cannot find (?:module|package)[^\n]*/) || [])[0] || "");
      resolve({ good: code !== 0 && hit && !crash, line: `MUTANT ${m.id}: ${crash ? `CRASHED, counted as survived (${crash.slice(0, 160)})` : code === 0 ? "STAYED GREEN (case measures nothing)" : hit ? "red for the right reason" : "red, but NOT the expected case"} | expected "${m.red}" | failed: ${failed.join(" ; ").slice(0, 160) || "(none)"}` });
    });
  });
  const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : null;
  const queue = MUT.filter((m) => !only || m.id === only);
  await Promise.all(Array.from({ length: 3 }, async () => { while (queue.length) { const r = await runOne(queue.shift()); console.log(r.line); if (r.good) ok++; else process.exitCode = 1; } }));
  console.log(`mutants: ${ok}/${only ? 1 : MUT.length} red for the right reason`);
  fs.rmSync(root, { recursive: true, force: true });
  process.exit(process.exitCode || 0);
}

// ---------------------------------------------------------------- harness
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok, detail }); if (!quiet) console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : " :: " + String(detail).slice(0, 400)}`); else if (!ok) console.log(`FAIL ${name} :: ${String(detail).slice(0, 200)}`); };

try {
  const lib = await import(pathToFileURL(path.join(dir, "lib-pipeline.mjs")).href + "?" + Math.random());
  const man = lib.loadManifest(path.join(skill, "pipeline.json")).manifest;
  const C = man.steps.find((s) => s.id === "client-copy"), P = man.steps.find((s) => s.id === "client-copy-pdf");
  const T = Date.now(), H = 3_600_000, vars = { url: "https://x.test/", pewp: "/r/p", runDir: "/r" };
  const J = JSON.stringify;
  // a fake file system: a map path -> { mtimeMs, size }; a path that is the start of a key is a folder (posix paths only)
  const mkio = (F) => {
    const keys = Object.keys(F), isDir = (p) => keys.some((k) => k.startsWith(p.replace(/\/+$/, "") + "/"));
    const gone = (p) => Object.assign(new Error("ENOENT " + p), { code: "ENOENT" });
    return {
      existsSync: (p) => p in F || isDir(p),
      statSync: (p) => { if (p in F) return { size: 9, ...F[p], isDirectory: () => false }; if (isDir(p)) return { size: 0, mtimeMs: 0, isDirectory: () => true }; throw gone(p); },
      readdirSync: (p) => { if (!isDir(p)) throw gone(p); const b = p.replace(/\/+$/, "") + "/"; return [...new Set(keys.filter((k) => k.startsWith(b)).map((k) => k.slice(b.length).split("/")[0]))]; },
    };
  };
  const DAY = "2026-11-13", HTML = `/r/p/client-copy/Alder-website-review-${DAY}-draft.html`, TSV = `/r/p/client-copy/numbers-${DAY}.tsv`, PDF = `/r/p/client-copy/Alder-website-review-${DAY}-draft.pdf`;
  // every input of the copy as one file at T-3H (a folder gets a dated file, a * a date), the client file, the engine's log at T-30 s, the copy's two files at T-H
  const world = (over = {}) => {
    const F = {};
    for (const raw of C?.inputs || []) { let p = lib.substitute(raw, vars); if (p.endsWith("/")) p += `${DAY}.json`; F[p.replace(/\*/g, DAY)] = { mtimeMs: T - 3 * H }; }
    Object.assign(F, { "/r/p/client-copy.json": { mtimeMs: T - 3 * H }, "/r/p/seo-run.json": { mtimeMs: T - 30_000 }, [HTML]: { mtimeMs: T - H }, [TSV]: { mtimeMs: T - H }, "/r/p/domain-facts/lead.json": { mtimeMs: T - H } }, over);
    for (const k of Object.keys(F)) if (F[k] === null) delete F[k];
    return F;
  };
  const adopt = (step, F) => lib.adoptStep(step, { vars, now: T, io: mkio(F) });
  const inputOf = (name) => `/r/p/${name}`;
  const MIN = 60_000;

  // case 1: the steps as designed
  {
    const ok = !!C && !!P;
    let valid = { ok: false };
    try { valid = lib.validateManifest(man, { skillDir: skill }); } catch (e) { valid = { ok: false, err: e.message }; }
    const noClient = ok && !J(C).includes("{client}") && !J(P).includes("{client}");
    check("case 1: the real manifest holds client-copy and client-copy-pdf as designed: script, args, inputs, outputs, evidence, dependsOn, needsBrowser, heavy, hits, kind, no {client}, and it is valid",
      ok && C.script === "scripts/analysis-copy.mjs" && J(C.args) === J(["{key}", "--pewp", "{pewp}", "--out", "{pewp}/client-copy"])
      && J(C.outputs) === J(["{pewp}/client-copy/*.html", "{pewp}/client-copy/numbers-*.tsv", "{pewp}/domain-facts/lead.json"]) && J(C.evidence) === J(["{pewp}/client-copy/*.html", "{pewp}/client-copy/numbers-*.tsv"]) && C.needsBrowser === "none" && C.heavy === false && C.hits === "none" && C.kind === "derived" && J(C.dependsOn) === J(["audit-writer", "verify"]) && J(C.after) === J(["analysis-judge"])   /* HEAD 2026-12-23 4:02 AM: a refused judge must not stop the report; the copy prints only from the writer's answer, so the judge is waited for ("after"), never needed */
      && P.script === "scripts/client-copy-pdf.mjs" && J(P.args) === J(["{pewp}/client-copy"]) && J(P.outputs) === J(["{pewp}/client-copy/*.pdf"]) && J(P.evidence) === J(P.outputs)
      && P.needsBrowser === "headless" && P.heavy === true && P.hits === "none" && P.kind === "derived" && P.timeoutMinutes === 20 && noClient && valid.ok === true,
      J({ C: C && { args: C.args, outputs: C.outputs, evidence: C.evidence, heavy: C.heavy }, P: P && { args: P.args, outputs: P.outputs, heavy: P.heavy, needsBrowser: P.needsBrowser }, noClient, valid: valid.ok ? true : (valid.problems || []).slice(0, 2) || valid.err }));
  }
  // case 2: what the copy reads, and the writer of it
  {
    const want = ["{pewp}/writer.json", "{pewp}/writer.sheet.json", "{pewp}/writer.answer.json", "{pewp}/profile.json"];
    const drop = (id) => { const m = structuredClone(man); for (const s of m.steps.filter((x) => x.id === "client-copy")) s.dependsOn = s.dependsOn.filter((d) => d !== id); const v = lib.validateManifest(m, { skillDir: skill }); return v.problems.some((p) => p.rule === "input-order" && p.step === "client-copy"); };
    const dropped = C ? ["audit-writer"].map((id) => [id, drop(id)])   /* HEAD 2026-12-23 4:02 AM: none of its files is the judge's any more */ : [];
    const own = lib.validateManifest(man, { skillDir: skill }).problems.filter((p) => p.rule === "input-order").map((p) => p.step);
    check("case 2: client-copy lists the files analysis-copy.mjs reads (the three files of the audit writer and the profile), none of the judge's, and depends on the audit writer that writes them",
      !!C && J(C.inputs) === J(want) && !C.inputs.includes("{pewp}/seo-run.json") && dropped.length === 1 && dropped.every(([, bad]) => bad) && own.length === 0,
      J({ steps: !!C, inputs: C && C.inputs, dropGivesInputOrder: dropped, inputOrderProblemsOfTheRealManifest: own }));
  }
  // case 3: THE FAULT
  {
    const a = C ? adopt(C, world()) : null, b = C ? adopt(C, world({ "/r/p/writer.json": { mtimeMs: T - 10 * MIN } })) : null;   // HEAD 2026-12-23 4:02 AM: the checked text the copy prints is the writer's
    check("case 3: THE FAULT: the writer's checked text written after the copy makes the step not done (input-newer), an older one leaves it done",
      !!a && a.ok === true && !!b && b.ok === false && b.rule === "input-newer" && String(b.input).endsWith("writer.json"), J([a && a.ok, b && [b.ok, b.rule, b.input]]));
  }
  // case 4: any source file, not the engine's log
  {
    const one = (p) => { const r = adopt(C, world({ [p]: { mtimeMs: T - 10 * MIN } })); return [p.split("/").slice(-2).join("/"), r.ok, r.rule]; };
    const judged = C ? ["analysis.json", "analysis.checked.json", "analysis.sheet.json"].map((n) => one(inputOf(n))) : [];   // HEAD 2026-12-23 4:02 AM: a judge that runs again changes nothing the copy prints
    const got = C ? [inputOf("writer.json"), inputOf("writer.sheet.json"), inputOf("writer.answer.json"), inputOf("profile.json")].map(one) : [];
    const log = C ? adopt(C, world({ "/r/p/seo-run.json": { mtimeMs: T - 5 * MIN } })) : null;
    check("case 4: any file of the writer or the profile written after the copy makes the step not done, the judge's files and the engine's log do not",
      got.length === 4 && judged.length === 3 && judged.every(([, ok]) => ok === true) && got.every(([, ok, rule]) => ok === false && rule === "input-newer") && !!log && log.ok === true && !C.inputs.some((x) => /seo-run\.json$/.test(x)), J({ got, judged, log: log && [log.ok, log.rule] }));
  }
  // case 5: the copy's evidence is its own html and numbers sheet, whatever the client file names them
  {
    const draft = C ? adopt(C, world()) : null;
    const fin = C ? adopt(C, world({ [HTML]: null, "/r/p/client-copy/Alder-website-review-2026-11-13.html": { mtimeMs: T - H } })) : null;
    const noHtml = C ? adopt(C, world({ [HTML]: null })) : null, noTsv = C ? adopt(C, world({ [TSV]: null })) : null;
    check("case 5: the copy's evidence is its own html and tsv, whatever the client file names them",
      !!draft && draft.ok === true && !!fin && fin.ok === true && !!noHtml && noHtml.ok === false && noHtml.rule === "evidence" && !!noTsv && noTsv.ok === false && noTsv.rule === "evidence",
      J([draft && draft.ok, fin && fin.ok, noHtml && [noHtml.ok, noHtml.rule], noTsv && [noTsv.ok, noTsv.rule]]));
  }
  // case 6: the client file absent is a missing input the engine can name, not a pass
  {
    const F = world({ "/r/p/writer.sheet.json": null }), io = mkio(F);
    const r = C ? lib.adoptStep(C, { vars, now: T, io }) : null;
    const raw = "{pewp}/writer.sheet.json", writers = man.steps.filter((s) => (s.outputs || []).some((o) => lib.covers(o, raw) || lib.covers(raw, o))).map((s) => s.id);
    check("case 6: the writer's number sheet absent is a missing input the engine can name, not a pass, and the audit writer writes it (HEAD 2026-12-23 4:02 AM: the judge's sheet is no input)",
      !!C && C.inputs.includes(raw) && J(writers) === J(["audit-writer"]) && !!r && (r.missingInputs || []).includes("/r/p/writer.sheet.json") && lib.globPaths("/r/p/writer.sheet.json", { io }).length === 0,
      J({ writers, missing: r && r.missingInputs }));
  }
  // case 7: the PDF step follows the html
  {
    const base = { [PDF]: { mtimeMs: T - 30 * MIN } };
    const a = P ? adopt(P, world(base)) : null, b = P ? adopt(P, world({ ...base, [HTML]: { mtimeMs: T - 10 * MIN } })) : null, c = P ? adopt(P, world()) : null;
    check("case 7: the PDF step depends on the copy; a newer html makes it not done (input-newer), a pdf newer than the html is done, no pdf is missing (evidence)",
      !!P && J(P.dependsOn) === J(["client-copy"]) && !!a && a.ok === true && !!b && b.ok === false && b.rule === "input-newer" && String(b.input).endsWith(".html") && !!c && c.ok === false && c.rule === "evidence",
      J({ dependsOn: P && P.dependsOn, a: a && a.ok, b: b && [b.ok, b.rule, b.input], c: c && [c.ok, c.rule] }));
  }
} catch (e) {
  check("test harness ran to the end", false, e.stack || e);
}

const failed = results.filter((r) => !r.ok);
console.log(`${results.length - failed.length}/${results.length} passed${failed.length ? "; FAILED: " + failed.map((r) => r.name.split(":")[0] + ": " + r.name.slice(r.name.indexOf(":") + 2, 60)).join(" | ") : ""}`);
process.exit(failed.length ? 1 : 0);
