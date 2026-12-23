// Usage: node test-page-plan-step.mjs [--scripts <dir>] [--no-mutants] [--json]
// Test of the page-plan step (job PAGE-PLAN): the manifest's last step runs plan-site.mjs after the analysis; plan/summary.md lists the page
// titles under the count; a stale business.json makes the step BLOCKED (exit 3 with --as-step), while plan-site without --as-step keeps
// exit 1 (its documented contract). Runs on the fixtures only, in a temporary folder. No network, no browser.
// S7 (job RUN-ENDS-PDF-AND-PLAN): one run (runSeo on a temp copy of the skill, an invented bakery with no site) ends with BOTH client-copy-pdf and page-plan done; the print is a stub (no browser).
// Mutants (watched-fail, run by the kit): the flag ignored, the summary dropping its first title, and page-plan skipped so the run ends without the plan.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main, checker, J, W as writeJ, mkTmp, rmTmp } from "./lib-test-kit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(here, "..", "fixtures");
const { PLAN_FLAGS } = await import(pathToFileURL(path.join(FIX, "build-fixtures.mjs")).href);
const argv = process.argv.slice(2);
const scriptsDir = path.resolve(argv.includes("--scripts") ? argv[argv.indexOf("--scripts") + 1] : here);
const lastLine = (s) => String(s || "").trim().split("\n").pop() || "";

// an invented business read that holds: each row is a field of the run's own business.json
const writeRead = (pewp) => {
  const rows = [{ file: "business.json", field: "name", quote: JSON.parse(fs.readFileSync(path.join(pewp, "business.json"), "utf8")).name }];
  fs.writeFileSync(path.join(pewp, "business-read.json"), JSON.stringify({ version: 1, step: "business-read", read: { siteType: { value: "bakery", rows }, audiences: [{ value: "people who buy bread", rows }] }, questions: [] }));
};

async function scenarios(dir, mu = null) {
  const R = [];
  const check = checker(R);
  const steps = J(path.join(here, "..", "pipeline.json")).steps;
  if (mu && mu.manifest) mu.manifest(steps);   // a manifest-level mutant edits the loaded manifest (the kit copies scripts/ only, so it cannot patch pipeline.json)
  const at = steps.findIndex((s) => s.id === "client-copy-pdf");
  const ps = steps.find((s) => s.id === "page-plan") || null;
  const deps = (ps && ps.dependsOn) || [];
  const pargs = (ps && ps.args) || [];
  check("S1: page-plan comes right after client-copy-pdf, in station report, and approve-plan is the last step", ps !== null && steps.indexOf(ps) === at + 1 && steps.length === at + 3 && steps[at + 2].id === "approve-plan" && ps.station === "report", "steps: " + steps.map((s) => s.id).join(","));
  const waits = (ps && ps.after) || []; // since 2026-12-23 the plan is made also when the judging of the analysis stopped: it waits for its end, whatever its state, and for the signature of the targets
  check("S1b: page-plan depends on targets-validate, starts after analysis-judge and approve-targets have ended, and has no skipWhen (a site-none business still runs it)", deps.includes("targets-validate") && waits.includes("analysis-judge") && waits.includes("approve-targets") && !(ps && ps.skipWhen), JSON.stringify([deps, waits]));
  check("S1c: page-plan runs plan-site.mjs with --require-approved-business and --as-step", ps !== null && ps.script === "scripts/plan-site.mjs" && pargs.includes("--require-approved-business") && pargs.includes("--require-business-read") && pargs.includes("--as-step"), JSON.stringify(pargs));

  const tmp = mkTmp("pageplan");
  try {
    const pewp = path.join(tmp, "pewp");
    fs.cpSync(path.join(FIX, "pewp"), pewp, { recursive: true });
    const bizPath = path.join(pewp, "business.json");
    fs.mkdirSync(path.join(pewp, "approved"), { recursive: true });
    fs.copyFileSync(bizPath, path.join(pewp, "approved", "business.json"));
    const sha = createHash("sha256").update(fs.readFileSync(bizPath)).digest("hex");
    fs.writeFileSync(path.join(pewp, "approved", "lock.json"), JSON.stringify({ business: { approvedBy: "Test Owner", files: { "business.json": sha } } }));
    const run = (extra) => spawnSync(process.execPath, [path.join(dir, "plan-site.mjs"), pewp, ...PLAN_FLAGS, "--require-approved-business", ...extra], { encoding: "utf8", timeout: 120000 });

    const ok = run([]);
    check("S2: plan-site on the approved fixture passes (exit 0, PASS plan line)", ok.status === 0 && /^PASS plan /m.test(ok.stdout), ok.status + " " + ok.stdout + ok.stderr);
    const sm = J(path.join(pewp, "plan", "sitemap.json"));
    const sum = fs.readFileSync(path.join(pewp, "plan", "summary.md"), "utf8");
    const bullets = sum.split("\n").filter((l) => /^- /.test(l));
    check("S2b: summary.md states the page count, then lists one title per page of sitemap.json", sm.pages.length > 0 && bullets.length === sm.pages.length && Number((/^(\d+) pages: /m.exec(sum) || [])[1]) === sm.pages.length && sum.search(/^\d+ pages: /m) < sum.indexOf("\n- ") && sm.pages.every((p) => bullets.some((b) => b.includes(p.title))), bullets.length + " bullets for " + sm.pages.length + " pages");

    // the driver: the step as the manifest states it (its own args, its own evidence), run the way the runner runs it, then judged by the runner's own functions
    const lib = await import(pathToFileURL(path.join(here, "lib-pipeline.mjs")).href);
    writeRead(pewp);   // BUSINESS-READ: the manifest's step now asks for the business read
    const stepArgs = lib.substitute(pargs, { pewp });
    fs.rmSync(path.join(pewp, "plan"), { recursive: true, force: true });
    const drv = spawnSync(process.execPath, [path.join(dir, path.basename((ps && ps.script) || "plan-site.mjs")), ...stepArgs], { encoding: "utf8", timeout: 120000 });
    const dll = lastLine(drv.stdout);
    const doc = lib.stepOutcome(ps || {}, { code: drv.status, lastLine: dll });
    const ev = lib.evidenceState(ps || { evidence: [], outputs: [] }, { pewp }, { since: 0 });
    const dsm = fs.existsSync(path.join(pewp, "plan", "sitemap.json")) ? J(path.join(pewp, "plan", "sitemap.json")) : { pages: [] };
    const dsum = fs.existsSync(path.join(pewp, "plan", "summary.md")) ? fs.readFileSync(path.join(pewp, "plan", "summary.md"), "utf8") : "";
    const claimed = /^(\d+) pages: /m.exec(dsum);
    const titles = (dsum.split("Page titles:\n")[1] || "").split("\n\n")[0].split("\n"); // the block under "Page titles:"; the manifest's --own-facts also lists the pages it leaves out, as lines of their own
    check("S6: the driver run of the manifest's own step ends done with plan/sitemap.json and plan/summary.md, and summary.md states N pages and N titles equal to sitemap.json", drv.status === 0 && doc.outcome === "done" && ev.state === "done" && dsm.pages.length > 0 && claimed !== null && Number(claimed[1]) === dsm.pages.length && titles.length === dsm.pages.length && dsm.pages.every((p, i) => titles[i] === "- " + p.path + ": " + p.title), JSON.stringify({ code: drv.status, outcome: doc.outcome, evidence: ev.state, pages: dsm.pages.length, claimed: claimed && claimed[1], titles: titles.length }));
    check("S6c: with site none the step is ON (needsMet) and only approve-plan depends on page-plan, so the report is never held by it", ps !== null && lib.needsMet(ps, { site: "none" }).met === true && steps.filter((s) => (s.dependsOn || []).includes("page-plan")).map((s) => s.id).join() === "approve-plan", JSON.stringify(lib.needsMet(ps || {}, { site: "none" })));

    fs.appendFileSync(bizPath, "\n");
    const stale = run(["--as-step"]);
    const sl = lastLine(stale.stdout);
    check("S3: a stale business.json with --as-step ends BLOCKED: exit 3, last line BLOCKED with the approve unblock", stale.status === 3 && /^BLOCKED: business\.json is not the approved one \| unblocks: approve\.mjs .+ business --by NAME$/.test(sl), stale.status + " | " + sl + " | " + stale.stderr.slice(0, 200));
    const plain = run([]);
    check("S4: without --as-step the same refusal keeps exit 1 and prints no BLOCKED line (plan-site's documented contract)", plain.status === 1 && !/^BLOCKED:/m.test(plain.stdout + plain.stderr), plain.status + " " + plain.stdout + plain.stderr);
    const oc = lib.stepOutcome(ps || {}, { code: stale.status, lastLine: sl });
    check("S5: the runner reads that exit 3 and its line as BLOCKED (not FAILED)", oc.outcome === "blocked", JSON.stringify(oc));
  } finally {
    rmTmp(tmp);
  }

  // S8 (job PLAN-READS-FINDINGS): plan-site reads analysis.json (the plan rows, each a fix) and position.json (the places, with profile.json's position line);
  // summary.md names each fix and each place, and plan/sitemap.json keeps its keys. An invented bakery, two fixes, two places; no network.
  const t8 = mkTmp("pageplan-find");
  try {
    const pewp = path.join(t8, "pewp");
    fs.cpSync(path.join(FIX, "pewp"), pewp, { recursive: true });
    const bizPath = path.join(pewp, "business.json");
    fs.mkdirSync(path.join(pewp, "approved"), { recursive: true });
    fs.copyFileSync(bizPath, path.join(pewp, "approved", "business.json"));
    const sha = createHash("sha256").update(fs.readFileSync(bizPath)).digest("hex");
    fs.writeFileSync(path.join(pewp, "approved", "lock.json"), JSON.stringify({ business: { approvedBy: "Test Owner", files: { "business.json": sha } } }));
    const run8 = () => spawnSync(process.execPath, [path.join(dir, "plan-site.mjs"), pewp, ...PLAN_FLAGS, "--require-approved-business"], { encoding: "utf8", timeout: 120000 });
    const bare = run8();
    const keysBare = bare.status === 0 ? Object.keys(J(path.join(pewp, "plan", "sitemap.json"))).join(",") : "";
    const sumBare = fs.existsSync(path.join(pewp, "plan", "summary.md")) ? fs.readFileSync(path.join(pewp, "plan", "summary.md"), "utf8") : "";
    check("S8a: with no analysis.json and no position.json the plan still passes and summary.md says no findings were read", bare.status === 0 && /Findings: none read/.test(sumBare), bare.status + " " + sumBare.slice(0, 200));
    writeJ(path.join(pewp, "analysis.json"), { business: "Invented Loaves Bakery", plan: [{ fix: "speed", why: "The phone page is slow." }, { fix: "card", why: "Profiles are not named." }] });
    writeJ(path.join(pewp, "position.json"), { position: { site: "none", reach: "local", places: [{ id: "p1", kind: "branch", city: "Ashford Vale", state: "OR", address: "1 Mill Lane", profile: "none" }, { id: "p2", kind: "served", city: "Brook End", state: "OR", address: "", profile: "none" }] }, answers: [] });
    writeJ(path.join(pewp, "profile.json"), { step: "client-profile", position: { line: "local bakery with no site", state: "given", fired: ["site-none"], notes: [] }, stations: [] });
    const withF = run8();
    const sumF = fs.existsSync(path.join(pewp, "plan", "summary.md")) ? fs.readFileSync(path.join(pewp, "plan", "summary.md"), "utf8") : "";
    const keysF = withF.status === 0 ? Object.keys(J(path.join(pewp, "plan", "sitemap.json"))).join(",") : "";
    check("S8: summary.md names each fix of analysis.json (speed, card) as a task row", withF.status === 0 && /^- fix speed: /m.test(sumF) && /^- fix card: /m.test(sumF), withF.status + " " + withF.stdout.slice(0, 200) + " | " + sumF.slice(0, 400));
    check("S8b: summary.md names each place of position.json (Ashford Vale, Brook End) and the position line of profile.json", /Ashford Vale/.test(sumF) && /Brook End/.test(sumF) && /local bakery with no site/.test(sumF), sumF.slice(0, 400));
    check("S8c: plan/sitemap.json keeps the same keys with and without the findings", keysBare !== "" && keysBare === keysF, keysBare + " vs " + keysF);
    // S8d: the id is shown with its words from client-copy/fixes.json (a mutant copy of scripts/ has no client-copy beside it: the check then stands down)
    const fixesFile = path.join(dir, "..", "client-copy", "fixes.json");
    const speedWords = fs.existsSync(fixesFile) ? ((J(fixesFile).find((x) => x.id === "speed") || {}).fix || "NO-SPEED-ROW") : null;
    check("S8d: the fix row carries the words of that fix from client-copy/fixes.json", speedWords === null || sumF.includes("- fix speed: " + speedWords), String(speedWords) + " | " + sumF.slice(0, 400));
    // S8e: an analysis.json that cannot be parsed is named in summary.md, never guessed; the plan still passes
    fs.writeFileSync(path.join(pewp, "analysis.json"), "{ not json");
    const badA = run8();
    const sumBad = fs.existsSync(path.join(pewp, "plan", "summary.md")) ? fs.readFileSync(path.join(pewp, "plan", "summary.md"), "utf8") : "";
    check("S8e: an unparseable analysis.json is named as not read and no fix row is made from it", badA.status === 0 && /^Not read \(cannot be parsed\): analysis\.json/m.test(sumBad) && !/^- fix /m.test(sumBad), badA.status + " | " + sumBad.slice(0, 400));
  } finally {
    rmTmp(t8);
  }

  // S9 (job PAGE-PLAN-NO-SITE): a business with NO domain (no site): the plan still passes, writes plan/sitemap.json and plan/summary.md, and no plan file holds "undefined"
  const t9 = mkTmp("pageplan-nosite");
  try {
    const pewp = path.join(t9, "pewp");
    fs.cpSync(path.join(FIX, "pewp"), pewp, { recursive: true });
    fs.rmSync(path.join(pewp, "plan"), { recursive: true, force: true });
    const bizPath = path.join(pewp, "business.json");
    const biz9 = J(bizPath);
    biz9.domain = "not decided yet";
    writeJ(bizPath, biz9);
    fs.mkdirSync(path.join(pewp, "approved"), { recursive: true });
    fs.copyFileSync(bizPath, path.join(pewp, "approved", "business.json"));
    const sha9 = createHash("sha256").update(fs.readFileSync(bizPath)).digest("hex");
    fs.writeFileSync(path.join(pewp, "approved", "lock.json"), JSON.stringify({ business: { approvedBy: "Test Owner", files: { "business.json": sha9 } } }));
    const ns = spawnSync(process.execPath, [path.join(dir, "plan-site.mjs"), pewp, ...PLAN_FLAGS, "--require-approved-business"], { encoding: "utf8", timeout: 120000 });
    const planDir = path.join(pewp, "plan");
    const planFiles = fs.existsSync(planDir) ? fs.readdirSync(planDir, { recursive: true }).map(String).filter((n) => fs.statSync(path.join(planDir, n)).isFile()) : [];
    const withTarget = planFiles.filter((n) => /--target not decided yet/.test(fs.readFileSync(path.join(planDir, n), "utf8")));
    const offLine = (planFiles.includes("offsite.json") ? fs.readFileSync(path.join(planDir, "offsite.json"), "utf8") : "").match(/"unblock": ?"([^"]*)"/);
    check("S9: a business with no site (domain not decided yet): exit 0, plan/sitemap.json and plan/summary.md written, no plan file holds \"--target not decided yet\"", ns.status === 0 && planFiles.includes("sitemap.json") && planFiles.includes("summary.md") && withTarget.length === 0, ns.status + " | --target text in: " + withTarget.join(",") + " | files: " + planFiles.join(",") + " | " + (ns.stderr || ns.stdout).slice(0, 200));
    check("S9b: the off-site unblock line says the business has no site and names the competitors", offLine === null || (/no site/.test(offLine[1]) && /--competitor /.test(offLine[1])), offLine ? offLine[1] : "no unblock line");
  } finally {
    rmTmp(t9);
  }

  // S7: one run ends with the PDF and the page plan both done (no order promised: no edge joins the two)
  const t7 = mkTmp("pageplan-run");
  try {
    const SKILL = path.resolve(here, "..");
    const REPO = path.resolve(SKILL, "..", "..");
    const skill = path.join(t7, "skill");
    fs.cpSync(dir, path.join(skill, "scripts"), { recursive: true });
    fs.cpSync(path.join(SKILL, "schemas"), path.join(skill, "schemas"), { recursive: true });
    if (fs.existsSync(path.join(SKILL, "rules"))) fs.cpSync(path.join(SKILL, "rules"), path.join(skill, "rules"), { recursive: true });   // plan-site reads rules/industries beside scripts/
    const STUB = "import fs from 'node:fs'; import path from 'node:path'; console.log('stub step ' + path.basename(process.argv[1]));\n";
    const STUB_HTML = "import fs from 'node:fs'; import path from 'node:path'; const d = process.argv[2]; fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'invented-loaves.html'), '<html><body>Invented Loaves Bakery</body></html>'); console.log('stub client-copy wrote the page');\n";
    const STUB_PDF = "import fs from 'node:fs'; import path from 'node:path'; const d = process.argv[2]; fs.writeFileSync(path.join(d, 'invented-loaves.pdf'), '%PDF-1.4 stub print, no browser\\n'); console.log('stub client-copy-pdf wrote the pdf');\n";
    fs.writeFileSync(path.join(skill, "scripts", "fx-step.mjs"), STUB);
    fs.writeFileSync(path.join(skill, "scripts", "fx-copy.mjs"), STUB_HTML);
    fs.writeFileSync(path.join(skill, "scripts", "client-copy-pdf.mjs"), STUB_PDF);   // the headless print is test-client-copy-pdf.mjs's; here a stub
    const host = "invented-loaves.test";
    const d = path.join(skill, "site-checks", host), pewp = path.join(d, ".pewp");
    fs.cpSync(path.join(FIX, "pewp"), pewp, { recursive: true });
    fs.rmSync(path.join(pewp, "plan"), { recursive: true, force: true });
    const biz = J(path.join(pewp, "business.json"));
    biz.name = "Invented Loaves Bakery";
    writeJ(path.join(pewp, "business.json"), biz);
    fs.mkdirSync(path.join(pewp, "approved"), { recursive: true });
    fs.copyFileSync(path.join(pewp, "business.json"), path.join(pewp, "approved", "business.json"));
    const sha7 = createHash("sha256").update(fs.readFileSync(path.join(pewp, "business.json"))).digest("hex");
    writeJ(path.join(pewp, "approved", "lock.json"), { business: { approvedBy: "Test Owner", files: { "business.json": sha7 } } });
    writeJ(path.join(pewp, "position.json"), { position: { site: "none" }, answers: [] });   // a bakery with no site: the real page-plan has no skipWhen, so it still runs
    writeRead(pewp);   // BUSINESS-READ: the real page-plan asks for the business read
    fs.mkdirSync(path.join(d, "work"), { recursive: true });
    const St = (id, over) => Object.assign({ id, module: "report", what: "step " + id, script: "scripts/fx-step.mjs", args: [], inputs: [], outputs: [], dependsOn: [], needsBrowser: "none", needsAi: false, needsPerson: false, needsKeys: [], heavy: false, hits: "none", pace: null, timeoutMinutes: 2, evidence: [], kind: "derived", maxAgeDays: null }, over);
    const real = (id) => steps.find((s) => s.id === id);   // the loaded manifest (a mutant has edited it)
    const pdfReal = real("client-copy-pdf"), planReal = real("page-plan");
    const rows = [
      St("targets-validate"), St("analysis-judge"),
      St("client-copy", { script: "scripts/fx-copy.mjs", args: ["{pewp}/client-copy"], outputs: ["{pewp}/client-copy/*.html"], evidence: ["{pewp}/client-copy/*.html"], dependsOn: ["analysis-judge"] }),
      pdfReal && Object.assign({}, pdfReal, { needsBrowser: "none", heavy: false }),   // the real step, but no browser and no heavy lane
      planReal,
    ].filter(Boolean);
    const manifest = { version: 1, name: "t", what: "t", steps: rows };
    const { runSeo } = await import(pathToFileURL(path.join(REPO, "tools", "omnikom-cli", "lib", "seo-run.mjs")).href);
    const heavyScript = path.join(REPO, "tools", "omnikom-cli", "test", "fixtures", "seo", "fake-heavy.mjs");
    const began = Date.now();
    let got = null, err = "";
    try {
      got = await runSeo({ manifest, skillDir: skill, data: skill, repoRoot: REPO, url: "https://" + host + "/", client: "demo", env: process.env, heavyScript });
    } catch (e) { err = String((e && e.stack) || e).slice(0, 400); }
    const row = (id) => (got && got.steps.find((s) => s.id === id)) || {};
    const fresh = (p) => fs.existsSync(p) && fs.statSync(p).mtimeMs >= began - 2000;
    const pdfs = fs.existsSync(path.join(pewp, "client-copy")) ? fs.readdirSync(path.join(pewp, "client-copy")).filter((n) => n.endsWith(".pdf")) : [];
    check("S7: one run ends with client-copy-pdf and page-plan both done (RUN), the PDF, plan/sitemap.json and plan/summary.md written after the run began", row("client-copy-pdf").state === "RUN" && row("page-plan").state === "RUN" && pdfs.length > 0 && pdfs.every((n) => fresh(path.join(pewp, "client-copy", n))) && fresh(path.join(pewp, "plan", "sitemap.json")) && fresh(path.join(pewp, "plan", "summary.md")), JSON.stringify({ err, pdf: row("client-copy-pdf").state, plan: row("page-plan").state + " " + String(row("page-plan").line || row("page-plan").reason || "").slice(0, 200), pdfs, sitemap: fs.existsSync(path.join(pewp, "plan", "sitemap.json")), summary: fs.existsSync(path.join(pewp, "plan", "summary.md")) ? "present" : "plan/summary.md missing" }));
  } finally {
    rmTmp(t7);
  }
  return R;
}

const MUTANTS = [
  { name: "page-plan does not wait for analysis-judge", patches: [], manifest: (st) => { const p = st.find((s) => s.id === "page-plan"); if (p) p.after = (p.after || []).filter((d) => d !== "analysis-judge"); }, expect: [/^S1b:/] },
  { name: "site-none skips the step", patches: [], manifest: (st) => { const p = st.find((s) => s.id === "page-plan"); if (p) p.skipWhen = ["site-none"]; }, expect: [/^S1b:/, /^S6c:/] },
  { name: "page-plan skipped so the run ends without the plan", patches: [], manifest: (st) => { const p = st.find((s) => s.id === "page-plan"); if (p) p.skipWhen = ["site-none"]; }, expect: [/^S7: one run ends with client-copy-pdf and page-plan both done/] },
  { name: "summary count off by one", patches: [{ file: "plan-site.mjs", from: "`${pages.length} pages: ", to: "`${pages.length + 1} pages: " }], expect: [/^S2b:/, /^S6:/] },
  { name: "the --as-step flag ignored", patches: [{ file: "plan-site.mjs", from: 'if (args.includes("--as-step")) {', to: "if (false) {" }], expect: [/^S3:/, /^S5:/] },
  { name: "summary drops its first title", patches: [{ file: "plan-site.mjs", from: "pages.map((x) => \x60- \x24{x.path}", to: "pages.slice(1).map((x) => \x60- \x24{x.path}" }], expect: [/^S2b:/] },
  { name: "the no-site unblock line prints --target not decided yet", patches: [{ file: "plan-site.mjs", from: 'business.domain === "not decided yet" ? \x60the business', to: 'false ? \x60the business' }], expect: [/^S9/] },
  { name: "plan-site stops reading analysis.json", patches: [{ file: "lib-plan.mjs", from: "const an = rd(\"analysis.json\");", to: "const an = null;" }], expect: [/^S8:/] },
  { name: "plan-site stops reading the places of position.json", patches: [{ file: "lib-plan.mjs", from: "if (pos && Array.isArray(pos.places))", to: "if (false && pos && Array.isArray(pos.places))" }], expect: [/^S8b:/] },
  { name: "plan-site stops reading profile.json's position line", patches: [{ file: "lib-plan.mjs", from: "if (isObj(pr) && isObj(pr.position) &&", to: "if (false && isObj(pr) && isObj(pr.position) &&" }], expect: [/^S8b:/] },
];

process.exitCode = await main({ label: "PAGE PLAN STEP", scenarios, MUTANTS, scriptsDir, argv });
