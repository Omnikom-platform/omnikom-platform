// Usage: node test-page-plan-step.mjs [--scripts <dir>] [--no-mutants] [--json]
// Test of the page-plan step (job PAGE-PLAN): the manifest's last step runs plan-site.mjs after the analysis; plan/summary.md lists the page
// titles under the count; a stale business.json makes the step BLOCKED (exit 3 with --as-step), while plan-site without --as-step keeps
// exit 1 (its documented contract). Runs on the fixtures only, in a temporary folder. No network, no browser.
// Mutants (watched-fail, run by the kit): the flag ignored, and the summary dropping its first title.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main, checker, J, mkTmp, rmTmp } from "./lib-test-kit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(here, "..", "fixtures");
const { PLAN_FLAGS } = await import(pathToFileURL(path.join(FIX, "build-fixtures.mjs")).href);
const argv = process.argv.slice(2);
const scriptsDir = path.resolve(argv.includes("--scripts") ? argv[argv.indexOf("--scripts") + 1] : here);
const lastLine = (s) => String(s || "").trim().split("\n").pop() || "";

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
  check("S1b: page-plan depends on analysis-judge and targets-validate and has no skipWhen (a site-none business still runs it)", deps.includes("analysis-judge") && deps.includes("targets-validate") && !(ps && ps.skipWhen), JSON.stringify(deps));
  check("S1c: page-plan runs plan-site.mjs with --require-approved-business and --as-step", ps !== null && ps.script === "scripts/plan-site.mjs" && pargs.includes("--require-approved-business") && pargs.includes("--as-step"), JSON.stringify(pargs));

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
    check("S2b: summary.md states the page count, then lists one title per page of sitemap.json", sm.pages.length > 0 && bullets.length === sm.pages.length && Number((/^(\d+) pages \(/m.exec(sum) || [])[1]) === sm.pages.length && sum.search(/^\d+ pages \(/m) < sum.indexOf("\n- ") && sm.pages.every((p) => bullets.some((b) => b.includes(p.title))), bullets.length + " bullets for " + sm.pages.length + " pages");

    // the driver: the step as the manifest states it (its own args, its own evidence), run the way the runner runs it, then judged by the runner's own functions
    const lib = await import(pathToFileURL(path.join(here, "lib-pipeline.mjs")).href);
    const stepArgs = lib.substitute(pargs, { pewp });
    fs.rmSync(path.join(pewp, "plan"), { recursive: true, force: true });
    const drv = spawnSync(process.execPath, [path.join(dir, path.basename((ps && ps.script) || "plan-site.mjs")), ...stepArgs], { encoding: "utf8", timeout: 120000 });
    const dll = lastLine(drv.stdout);
    const doc = lib.stepOutcome(ps || {}, { code: drv.status, lastLine: dll });
    const ev = lib.evidenceState(ps || { evidence: [], outputs: [] }, { pewp }, { since: 0 });
    const dsm = fs.existsSync(path.join(pewp, "plan", "sitemap.json")) ? J(path.join(pewp, "plan", "sitemap.json")) : { pages: [] };
    const dsum = fs.existsSync(path.join(pewp, "plan", "summary.md")) ? fs.readFileSync(path.join(pewp, "plan", "summary.md"), "utf8") : "";
    const claimed = /^(\d+) pages \(/m.exec(dsum);
    const titles = dsum.split("\n").filter((l) => /^- /.test(l));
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
  return R;
}

const MUTANTS = [
  { name: "page-plan dependsOn without analysis-judge", patches: [], manifest: (st) => { const p = st.find((s) => s.id === "page-plan"); if (p) p.dependsOn = p.dependsOn.filter((d) => d !== "analysis-judge"); }, expect: [/^S1b:/] },
  { name: "site-none skips the step", patches: [], manifest: (st) => { const p = st.find((s) => s.id === "page-plan"); if (p) p.skipWhen = ["site-none"]; }, expect: [/^S1b:/, /^S6c:/] },
  { name: "summary count off by one", patches: [{ file: "plan-site.mjs", from: "`${pages.length} pages (", to: "`${pages.length + 1} pages (" }], expect: [/^S2b:/, /^S6:/] },
  { name: "the --as-step flag ignored", patches: [{ file: "plan-site.mjs", from: 'if (args.includes("--as-step")) {', to: "if (false) {" }], expect: [/^S3:/, /^S5:/] },
  { name: "summary drops its first title", patches: [{ file: "plan-site.mjs", from: "pages.map((x) => \x60- \x24{x.path}", to: "pages.slice(1).map((x) => \x60- \x24{x.path}" }], expect: [/^S2b:/] },
];

process.exitCode = await main({ label: "PAGE PLAN STEP", scenarios, MUTANTS, scriptsDir, argv });
