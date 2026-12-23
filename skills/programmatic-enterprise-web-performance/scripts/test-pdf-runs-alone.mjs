// Usage: node test-pdf-runs-alone.mjs [--scripts <dir>] [--no-mutants] [--json]
// Test of job PDF-RUNS-ALONE: the client copy waits for verify (a verify SKIPPED with a reason counts as met; FAILED or BLOCKED stops the copy), and the PDF step seeds its own print profile.
// (a) client-copy starts only after verify ends (real manifest edge, one run on a temp copy of the skill, invented bakery); (b) a verify SKIPPED lets it run; (c) a verify FAILED or BLOCKED stops it;
// (d) printCopy on a fresh profile folder with no Local State seeds it and starts the browser (fake spawn) instead of ending BLOCKED: the shared print profile.
// No network, no browser. Mutants (watched-fail, run by the kit): the verify edge dropped, the self-seed dropped.
import fs from "node:fs";
import path from "node:path";
import { EventEmitter } from "node:events";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main, checker, J, W as writeJ, mkTmp, rmTmp } from "./lib-test-kit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const scriptsDir = path.resolve(argv.includes("--scripts") ? argv[argv.indexOf("--scripts") + 1] : here);

async function scenarios(dir, mu = null) {
  const R = [];
  const check = checker(R);
  const SKILL = path.resolve(here, "..");
  const REPO = path.resolve(SKILL, "..", "..");
  const steps = J(path.join(here, "..", "pipeline.json")).steps;
  if (mu && mu.manifest) mu.manifest(steps);   // a manifest-level mutant edits the loaded manifest
  const real = (id) => steps.find((s) => s.id === id);
  const cc = real("client-copy"), vf = real("verify");
  // HEAD 2026-12-23 4:02 AM: a refused judge must not stop the report; the copy prints only from the writer's answer, so the judge is waited for ("after"), never needed
  check("S1: the manifest's client-copy depends on verify and waits for analysis-judge to end (after, not dependsOn); verify is a step of the manifest", !!cc && !!vf && cc.dependsOn.includes("verify") && !cc.dependsOn.includes("analysis-judge") && (cc.after || []).includes("analysis-judge"), JSON.stringify(cc && [cc.dependsOn, cc.after]));

  const { runSeo } = await import(pathToFileURL(path.join(REPO, "tools", "omnikom-cli", "lib", "seo-run.mjs")).href);
  const heavyScript = path.join(REPO, "tools", "omnikom-cli", "test", "fixtures", "seo", "fake-heavy.mjs");
  // one run of: analysis-judge (stub) -> verify (stub, ends the way the case says, after a pause) -> the real client-copy row with its script swapped for a stub that stamps the time it started
  const oneRun = async (verifyBody) => {
    const t = mkTmp("pdfalone");
    try {
      const skill = path.join(t, "skill");
      fs.cpSync(dir, path.join(skill, "scripts"), { recursive: true });
      fs.cpSync(path.join(SKILL, "schemas"), path.join(skill, "schemas"), { recursive: true });
      if (fs.existsSync(path.join(SKILL, "rules"))) fs.cpSync(path.join(SKILL, "rules"), path.join(skill, "rules"), { recursive: true });
      const host = "invented-loaves.test", d = path.join(skill, "site-checks", host), pewp = path.join(d, ".pewp");
      fs.cpSync(path.join(SKILL, "fixtures", "pewp"), pewp, { recursive: true });
      writeJ(path.join(pewp, "position.json"), { position: { site: "none" }, answers: [] });
      fs.mkdirSync(path.join(d, "work"), { recursive: true });
      const stamp = path.join(t, "stamp");
      fs.mkdirSync(stamp);
      const lit = JSON.stringify(stamp);
      fs.writeFileSync(path.join(skill, "scripts", "fx-step.mjs"), "console.log('stub step');\n");
      fs.writeFileSync(path.join(skill, "scripts", "fx-verify.mjs"), "import fs from 'node:fs'; import path from 'node:path'; await new Promise((r) => setTimeout(r, 1500)); fs.writeFileSync(path.join(" + lit + ", 'verify-ended'), String(Date.now())); " + verifyBody + "\n");
      fs.writeFileSync(path.join(skill, "scripts", "fx-copy.mjs"), "import fs from 'node:fs'; import path from 'node:path'; fs.writeFileSync(path.join(" + lit + ", 'copy-started'), String(Date.now())); const d = process.argv[2]; fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'invented-loaves.html'), '<html><body>Invented Loaves Bakery</body></html>'); fs.writeFileSync(path.join(d, 'numbers-invented-loaves.tsv'), 'a\\tb\\n'); console.log('stub client-copy wrote the page');\n");
      const St = (id, over) => Object.assign({ id, module: "report", what: "step " + id, script: "scripts/fx-step.mjs", args: [], inputs: [], outputs: [], dependsOn: [], needsBrowser: "none", needsAi: false, needsPerson: false, needsKeys: [], heavy: false, hits: "none", pace: null, timeoutMinutes: 2, evidence: [], kind: "derived", maxAgeDays: null }, over);
      const copyRow = Object.assign({}, cc, { script: "scripts/fx-copy.mjs", args: ["{pewp}/client-copy"], inputs: [], needsBrowser: "none", heavy: false, timeoutMinutes: 2 });
      const rows = [St("analysis-judge"), St("verify", { script: "scripts/fx-verify.mjs", dependsOn: ["analysis-judge"] }), copyRow];
      // any other step the real client-copy names stays out of the stub run: keep only its edges to the stub rows
      copyRow.dependsOn = copyRow.dependsOn.filter((x) => rows.some((r) => r.id === x));
      const manifest = { version: 1, name: "t", what: "t", steps: rows };
      let got = null, err = "";
      try { got = await runSeo({ manifest, skillDir: skill, data: skill, repoRoot: REPO, url: "https://" + host + "/", client: "demo", env: process.env, heavyScript }); } catch (e) { err = String((e && e.stack) || e).slice(0, 300); }
      const row = (id) => (got && got.steps.find((s) => s.id === id)) || {};
      const num = (f) => (fs.existsSync(path.join(stamp, f)) ? Number(fs.readFileSync(path.join(stamp, f), "utf8")) : null);
      return { err, verify: row("verify"), copy: row("client-copy"), vEnd: num("verify-ended"), cStart: num("copy-started") };
    } finally { rmTmp(t); }
  };
  const ok = await oneRun("console.log('stub verify done');");
  check("S2 (a): client-copy starts only after verify has ended (copy start stamp is not before the verify end stamp), and the run ends with the copy RUN", ok.vEnd !== null && ok.cStart !== null && ok.cStart >= ok.vEnd && ok.copy.state === "RUN", JSON.stringify({ err: ok.err, vEnd: ok.vEnd, cStart: ok.cStart, copy: ok.copy.state, verify: ok.verify.state }));
  const sk = await oneRun("console.log('SKIPPED: the local and AI-count parts are held'); process.exit(4);");
  check("S3 (b): a verify that ends SKIPPED with a reason lets client-copy run (verify SKIPPED, copy RUN, started after verify ended)", sk.verify.state === "SKIPPED" && sk.copy.state === "RUN" && sk.cStart !== null && sk.cStart >= sk.vEnd, JSON.stringify({ err: sk.err, verify: sk.verify.state, copy: sk.copy.state, vEnd: sk.vEnd, cStart: sk.cStart }));
  const fl = await oneRun("console.error('verify broke'); process.exit(1);");
  const bl = await oneRun("console.log('BLOCKED: a check needs a person | unblocks: a person answers'); process.exit(3);");
  check("S4 (c): a verify that FAILED or ended BLOCKED stops client-copy: it never started and its row is not RUN", fl.verify.state === "FAILED" && fl.cStart === null && fl.copy.state !== "RUN" && bl.verify.state === "BLOCKED" && bl.cStart === null && bl.copy.state !== "RUN", JSON.stringify({ failed: [fl.err, fl.verify.state, fl.copy.state, fl.cStart], blocked: [bl.err, bl.verify.state, bl.copy.state, bl.cStart] }));

  // (d) the print step on a fresh profile folder
  const t2 = mkTmp("pdfalone-seed");
  try {
    const S = await import(pathToFileURL(path.join(dir, "client-copy-pdf.mjs")).href + "?" + Math.random());
    const prof = path.join(t2, "fresh-profile"), htmlPath = path.join(t2, "copy.html"), outPath = path.join(t2, "copy.pdf");
    fs.writeFileSync(htmlPath, '<html><body><section class="cover">c</section></body></html>');
    const calls = []; let clock = 0;
    const io = { spawn: (exe, a) => { calls.push({ exe, a, seeded: fs.existsSync(path.join(prof, "Local State")) }); return new EventEmitter(); }, now: () => clock, nap: async (ms) => { clock += ms; } };
    const r = await S.printCopy({ htmlPath, outPath, exe: "fake-chrome", profileDir: prof, waitMs: 1000, stepMs: 1000 }, io);
    let st = null; try { st = J(path.join(prof, "Local State")); } catch { /* none */ }
    check("S5 (d): with no Local State the print step seeds the profile itself (os_password_blank false) BEFORE it starts the browser, and does not end BLOCKED: the shared print profile", r.state !== "blocked" && !/shared print profile/.test(r.line) && calls.length === 1 && calls[0].seeded === true && !!st && st.password_manager && st.password_manager.os_password_blank === false, JSON.stringify({ state: r.state, line: r.line, calls: calls.length, seededAtStart: calls[0] && calls[0].seeded, st }));
    const nb = await S.printCopy({ htmlPath, outPath, exe: null, profileDir: path.join(t2, "other-profile"), waitMs: 1000, stepMs: 1000 }, io);
    check("S6: with no browser the step is still BLOCKED and makes no profile", nb.state === "blocked" && !fs.existsSync(path.join(t2, "other-profile")), JSON.stringify(nb));
  } finally { rmTmp(t2); }
  return R;
}

const MUTANTS = [
  { name: "client-copy without the verify edge", patches: [], manifest: (st) => { const c = st.find((s) => s.id === "client-copy"); if (c) c.dependsOn = c.dependsOn.filter((d) => d !== "verify"); }, expect: [/^S1:/, /^S2 \(a\)/] },
  { name: "print step ends BLOCKED on a profile with no Local State (the old guard back)", patches: [{ file: "client-copy-pdf.mjs", from: "// no profile guard: spawnBrowser (lib-browser-profile.mjs) seeds \"Local State\" before every browser start, so the run needs no hand seed per machine\n", to: "  if (!fs.existsSync(path.join(profileDir, \"Local State\"))) return done(\"blocked\", \"BLOCKED: the shared print profile has no Local State | unblocks: run node scripts/client-copy-pdf.mjs --seed-profile\");\n" }], expect: [/^S5 \(d\)/] },
];

process.exitCode = await main({ label: "PDF RUNS ALONE", scenarios, MUTANTS, scriptsDir, argv });
